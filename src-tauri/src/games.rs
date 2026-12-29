//! Finds installed games and tells which programs are running. Uses only
//! launcher records, the registry and the process list; it never touches a
//! game's memory.

use serde::Serialize;
use std::path::{Path, PathBuf};
use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

#[derive(Serialize, Clone, Debug)]
pub struct Game {
    pub name: String,
    /// Install folder, or a single .exe for games without a known folder.
    pub path: String,
    pub running: bool,
}

pub struct Process {
    pub pid: u32,
    /// Full image path, or just the file name if Windows denies access.
    pub path: String,
}

/// Programs inside a game folder that run without the game itself.
const HELPERS: [&str; 10] = [
    "crash", "unins", "setup", "redist", "launcher", "anticheat", "eac_", "beservice", "overlay", "webhelper",
];

pub fn normalize(path: &str) -> String {
    path.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// Whether a running program belongs to the game at `game` (folder or .exe).
pub fn belongs_to(process: &str, game: &str) -> bool {
    let (process, game) = (normalize(process), normalize(game));
    let file = process.rsplit('\\').next().unwrap_or_default();
    if game.ends_with(".exe") {
        // Without access to the full path, the file name has to do.
        return process == game || (file == process && game.ends_with(&format!("\\{file}")));
    }
    process.strip_prefix(&game).is_some_and(|rest| rest.starts_with('\\'))
        && !HELPERS.iter().any(|helper| file.contains(helper))
}

pub fn running_processes() -> Vec<Process> {
    let mut list = Vec::new();
    // SAFETY: the snapshot handle is checked and closed, and `entry` carries
    // the size Windows requires before the first call.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return list;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snapshot, &mut entry) != 0;
        while more {
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
            let pid = entry.th32ProcessID;
            list.push(Process { pid, path: image_path(pid).unwrap_or(name) });
            more = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
    }
    list
}

fn image_path(pid: u32) -> Option<String> {
    // SAFETY: the handle is checked and closed; `len` holds the buffer size.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle == 0 {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(handle);
        (ok != 0).then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }
}

pub fn foreground_pid() -> u32 {
    let mut pid = 0;
    // SAFETY: both calls accept a null window and only write `pid`.
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), &mut pid) };
    pid
}

pub fn installed_games() -> Vec<Game> {
    let mut found = steam();
    found.extend(epic());
    found.extend(riot());
    found.extend(registry_folders("SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs", "InstallDir", None));
    found.extend(registry_folders("SOFTWARE\\WOW6432Node\\GOG.com\\Games", "path", Some("gameName")));

    let mut games: Vec<Game> = Vec::new();
    for (name, path) in found {
        if Path::new(&path).is_dir() && !games.iter().any(|g| normalize(&g.path) == normalize(&path)) {
            games.push(Game { name, path: path.replace('/', "\\"), running: false });
        }
    }
    // Windows remembers every game it noticed; add those no launcher listed.
    for exe in windows_games() {
        if !games.iter().any(|g| belongs_to(&exe, &g.path) || inside(&exe, &g.path)) {
            games.push(Game { name: exe_name(&exe), path: exe, running: false });
        }
    }

    let running = running_processes();
    for game in &mut games {
        game.running = running.iter().any(|p| belongs_to(&p.path, &game.path));
    }
    games.sort_by_key(|g| g.name.to_lowercase());
    games
}

fn inside(path: &str, folder: &str) -> bool {
    normalize(path).starts_with(&format!("{}\\", normalize(folder)))
}

/// Readable name for a bare executable, e.g. "AC2-Win64-Shipping.exe" -> "AC2".
pub fn exe_name(path: &str) -> String {
    let stem = Path::new(path).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    stem.trim_end_matches("-Win64-Shipping").to_string()
}

/// Value of `"key"   "value"` in Valve's text format, with `\\` unescaped.
fn vdf_values<'a>(text: &'a str, key: &'a str) -> impl Iterator<Item = String> + 'a {
    text.lines().filter_map(move |line| {
        let mut parts = line.trim().split('"');
        parts.next()?;
        if !parts.next()?.eq_ignore_ascii_case(key) {
            return None;
        }
        parts.next()?;
        Some(parts.next()?.replace("\\\\", "\\"))
    })
}

fn steam() -> Vec<(String, String)> {
    const REDISTRIBUTABLES: &str = "Steamworks Shared";
    let Ok(root) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey("Software\\Valve\\Steam")
        .and_then(|key| key.get_value::<String, _>("SteamPath"))
    else {
        return Vec::new();
    };
    let libraries = std::fs::read_to_string(Path::new(&root).join("steamapps/libraryfolders.vdf")).unwrap_or_default();
    let mut games = Vec::new();
    for library in vdf_values(&libraries, "path") {
        let apps = Path::new(&library).join("steamapps");
        for manifest in files(&apps, "acf") {
            let Ok(text) = std::fs::read_to_string(manifest) else { continue };
            let name = vdf_values(&text, "name").next();
            let dir = vdf_values(&text, "installdir").next();
            if let (Some(name), Some(dir)) = (name, dir) {
                if dir != REDISTRIBUTABLES {
                    games.push((name, apps.join("common").join(dir).to_string_lossy().into_owned()));
                }
            }
        }
    }
    games
}

fn epic() -> Vec<(String, String)> {
    files(&program_data().join("Epic/EpicGamesLauncher/Data/Manifests"), "item")
        .into_iter()
        .filter_map(|file| {
            let item: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
            let is_game = item["AppCategories"].as_array()?.iter().any(|c| c == "games");
            is_game.then_some(())?;
            Some((item["DisplayName"].as_str()?.to_string(), item["InstallLocation"].as_str()?.to_string()))
        })
        .collect()
}

fn riot() -> Vec<(String, String)> {
    let Ok(products) = std::fs::read_dir(program_data().join("Riot Games/Metadata")) else { return Vec::new() };
    products
        .flatten()
        .flat_map(|product| files(&product.path(), "yaml"))
        .filter_map(|file| {
            let text = std::fs::read_to_string(file).ok()?;
            let value = |key: &str| {
                let line = text.lines().find_map(|l| l.trim().strip_prefix(key)?.strip_prefix(':'))?;
                Some(line.trim().trim_matches('"').to_string()).filter(|v| !v.is_empty())
            };
            let path = value("product_install_full_path")?;
            let name = value("shortcut_name").map(|n| n.trim_end_matches(".lnk").to_string());
            Some((name.unwrap_or_else(|| folder_name(&path)), path))
        })
        .collect()
}

fn registry_folders(key: &str, path_value: &str, name_value: Option<&str>) -> Vec<(String, String)> {
    let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(key) else { return Vec::new() };
    root.enum_keys()
        .flatten()
        .filter_map(|id| {
            let game = root.open_subkey(id).ok()?;
            let path: String = game.get_value(path_value).ok()?;
            let name = name_value.and_then(|n| game.get_value(n).ok()).unwrap_or_else(|| folder_name(&path));
            Some((name, path))
        })
        .collect()
}

fn windows_games() -> Vec<String> {
    let temp = std::env::temp_dir().to_string_lossy().into_owned();
    let Ok(root) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("System\\GameConfigStore\\Children") else {
        return Vec::new();
    };
    let mut games: Vec<String> = root
        .enum_keys()
        .flatten()
        .filter_map(|id| root.open_subkey(id).ok()?.get_value("MatchedExeFullPath").ok())
        .filter(|exe: &String| Path::new(exe).is_file() && !inside(exe, &temp))
        .collect();
    games.sort_by_key(|exe| normalize(exe));
    games.dedup_by_key(|exe| normalize(exe));
    games
}

fn files(dir: &Path, extension: &str) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    entries.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == extension)).collect()
}

fn folder_name(path: &str) -> String {
    path.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or(path).to_string()
}

fn program_data() -> PathBuf {
    std::env::var_os("ProgramData").map_or_else(|| PathBuf::from("C:\\ProgramData"), PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_programs_in_the_game_folder() {
        let dir = "E:/SteamLibrary/steamapps/common/Deadlock/";
        assert!(belongs_to("e:\\steamlibrary\\steamapps\\common\\deadlock\\game\\bin\\win64\\project8.exe", dir));
        assert!(!belongs_to("E:\\SteamLibrary\\steamapps\\common\\Deadlock 2\\game.exe", dir));
        assert!(!belongs_to("E:\\SteamLibrary\\steamapps\\common\\Deadlock\\CrashHandler64.exe", dir));
        assert!(!belongs_to("project8.exe", dir));
    }

    #[test]
    fn matches_a_single_exe_by_path_or_bare_name() {
        let exe = "C:\\Games\\osu!.exe";
        assert!(belongs_to("c:\\games\\OSU!.exe", exe));
        assert!(belongs_to("osu!.exe", exe));
        assert!(!belongs_to("D:\\Other\\osu!.exe", exe));
        assert!(!belongs_to("su!.exe", exe));
    }

    #[test]
    fn reads_steam_text_files() {
        let text = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\SteamLibrary\"\n\t\t\"label\"\t\t\"\"\n\t}\n}";
        assert_eq!(vdf_values(text, "path").collect::<Vec<_>>(), ["D:\\SteamLibrary"]);
    }

    #[test]
    fn finds_this_test_among_the_running_programs() {
        let me = std::process::id();
        let own = std::env::current_exe().unwrap();
        let found = running_processes().into_iter().find(|p| p.pid == me).unwrap();
        assert_eq!(normalize(&found.path), normalize(&own.to_string_lossy()));
    }

    /// Prints what is found on this PC: cargo test lists_games -- --ignored --nocapture
    #[test]
    #[ignore]
    fn lists_games_on_this_pc() {
        for game in installed_games() {
            println!("{}{}  [{}]", if game.running { "* " } else { "  " }, game.name, game.path);
        }
    }
}
