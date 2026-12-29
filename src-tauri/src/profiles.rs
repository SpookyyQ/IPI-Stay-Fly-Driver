//! Saved mouse configurations and automatic switching while a game runs.

use crate::commands::{read_buttons, read_settings, ButtonAssignment, DeviceSettings};
use crate::device::{with_device, Device};
use crate::protocol::{self, DpiLedMode};
use crate::{commands, games};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

const WATCH_INTERVAL: Duration = Duration::from_secs(2);
/// Checks without the game before it counts as closed (it may just restart).
const CLOSED_AFTER: u8 = 3;

/// Everything that can be read back from the mouse, and so be restored.
#[derive(Serialize, Deserialize, Clone)]
pub struct Config {
    pub settings: DeviceSettings,
    pub buttons: Vec<ButtonAssignment>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub config: Config,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct GameRule {
    pub name: String,
    pub path: String,
    pub profile_id: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Data {
    pub profiles: Vec<Profile>,
    pub rules: Vec<GameRule>,
    pub auto_switch: bool,
    /// Settings from before the running game. On disk, so they also come back
    /// if the app or the PC is shut down during the game.
    pub before_game: Option<Config>,
}

pub struct Store {
    file: PathBuf,
    data: Data,
    /// The rule whose profile is on the mouse right now.
    active_rule: Option<GameRule>,
}

pub type SharedStore = Mutex<Store>;

impl Store {
    pub fn load(file: PathBuf) -> Self {
        let data = match std::fs::read_to_string(&file) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_else(|e| {
                // Keep the unreadable file instead of overwriting it.
                eprintln!("profiles.json is unreadable, starting empty: {e}");
                let _ = std::fs::rename(&file, file.with_extension("broken.json"));
                Data::default()
            }),
            Err(_) => Data::default(),
        };
        Store { file, data, active_rule: None }
    }

    /// Changes the data only if it could also be written to disk.
    fn update<T>(&mut self, change: impl FnOnce(&mut Data) -> Result<T, String>) -> Result<T, String> {
        let mut next = self.data.clone();
        let result = change(&mut next)?;
        write_file(&self.file, &next).map_err(|e| format!("could not save profiles: {e}"))?;
        self.data = next;
        Ok(result)
    }

    fn config(&self, id: &str) -> Result<Config, String> {
        self.data.profiles.iter().find(|p| p.id == id).map(|p| p.config.clone()).ok_or_else(|| "profile not found".into())
    }
}

fn write_file(file: &Path, data: &Data) -> std::io::Result<()> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    // Write next to it first, so a crash never leaves half a file behind.
    let temp = file.with_extension("tmp");
    std::fs::write(&temp, serde_json::to_string_pretty(data)?)?;
    std::fs::rename(temp, file)
}

fn lock(store: &SharedStore) -> std::sync::MutexGuard<'_, Store> {
    store.lock().unwrap_or_else(|e| e.into_inner())
}

// ── Reading and writing the mouse ──────────────────────────────────────────

fn read_config(dev: &Device) -> Result<Config, String> {
    let status = dev.exchange(&protocol::cmd_status())?;
    if !commands::is_awake(&status) {
        return Err("mouse is asleep".into());
    }
    Ok(Config { settings: read_settings(dev)?, buttons: read_buttons(dev)? })
}

fn read_mouse() -> Result<Config, String> {
    with_device(read_config)
}

/// The file can be edited by hand, so never send values the app itself would refuse.
fn validate(config: &Config) -> Result<(), String> {
    let s = &config.settings;
    let ok = s.dpi_values.iter().all(|d| (50..=42000).contains(d) && d % 50 == 0)
        && s.active_dpi_stage <= 3
        && s.full_power <= 1
        // 0-2, or the polling rate byte that the apply frame leaves in this register.
        && [0, 1, 2, 4, 8, 0x10, 0x20, 0x40].contains(&s.work_mode)
        && s.debounce <= 20
        && s.dpi_led_mode <= 2
        && s.dpi_led_brightness <= 10
        && (1..=5).contains(&s.breathing_speed)
        && (-45..=45).contains(&s.angle)
        && config.buttons.iter().all(|b| protocol::is_valid_button_slot(b.slot));
    if ok { Ok(()) } else { Err("profile contains invalid values".into()) }
}

/// The writes that turn `now` into `want`; empty if the mouse already matches.
fn changes(now: &Config, want: &Config) -> Vec<[u8; protocol::FRAME_LEN]> {
    let (n, w) = (&now.settings, &want.settings);
    let mut frames = Vec::new();

    if n.polling_rate != w.polling_rate {
        frames.push(protocol::cmd_polling_rate(w.polling_rate));
        frames.push(protocol::cmd_polling_rate_apply(w.polling_rate));
    }
    // After the polling rate, whose apply frame writes the same register.
    if n.work_mode != w.work_mode || n.polling_rate != w.polling_rate {
        frames.push(protocol::cmd_work_mode(w.work_mode));
    }
    if n.lod != w.lod { frames.push(protocol::cmd_lod(w.lod)); }
    if n.motion_sync != w.motion_sync { frames.push(protocol::cmd_motion_sync(w.motion_sync)); }
    if n.linear_correction != w.linear_correction { frames.push(protocol::cmd_linear_correction(w.linear_correction)); }
    if n.waveform_control != w.waveform_control { frames.push(protocol::cmd_waveform_control(w.waveform_control)); }
    if n.sleep != w.sleep { frames.push(protocol::cmd_sleep(w.sleep)); }
    if n.fps20k != w.fps20k { frames.push(protocol::cmd_fps20k(w.fps20k)); }
    if n.full_power != w.full_power { frames.push(protocol::cmd_working_mode(w.full_power)); }
    if n.rage_time != w.rage_time { frames.push(protocol::cmd_rage_time(w.rage_time)); }
    if n.debounce != w.debounce { frames.push(protocol::cmd_debounce(w.debounce)); }

    if n.dpi_led_mode != w.dpi_led_mode {
        let mode = match w.dpi_led_mode {
            0 => DpiLedMode::Off,
            1 => DpiLedMode::Solid,
            _ => DpiLedMode::Breathing,
        };
        frames.extend(protocol::cmd_dpi_led_mode(mode));
        frames.push(protocol::cmd_dpi_led_apply(mode));
    }
    if n.dpi_led_brightness != w.dpi_led_brightness {
        frames.push(protocol::cmd_dpi_led_brightness(protocol::brightness_to_raw(w.dpi_led_brightness)));
    }
    if n.breathing_speed != w.breathing_speed { frames.push(protocol::cmd_breathing_speed(w.breathing_speed)); }

    if n.angle_enabled != w.angle_enabled { frames.push(protocol::cmd_angle_enable(w.angle_enabled)); }
    if w.angle_enabled && n.angle != w.angle { frames.push(protocol::cmd_angle(w.angle)); }

    for stage in 0..4u8 {
        let dpi = w.dpi_values[stage as usize];
        if n.dpi_values[stage as usize] != dpi { frames.push(protocol::cmd_set_dpi(stage, dpi)); }
    }
    if n.active_dpi_stage != w.active_dpi_stage { frames.push(protocol::cmd_select_stage(w.active_dpi_stage)); }

    for button in &want.buttons {
        if now.buttons.contains(button) {
            continue;
        }
        if button.category == protocol::ACTION_KEYBOARD && button.modifier != 0 {
            frames.extend(protocol::cmd_button_keyboard(button.slot, button.modifier));
        } else {
            frames.push(protocol::cmd_button(button.slot, button.category, button.code, button.modifier));
        }
    }
    frames
}

/// Writes only what differs and reads back until the mouse really matches.
fn apply(config: &Config) -> Result<(), String> {
    validate(config)?;
    with_device(|dev| {
        for _ in 0..3 {
            let frames = changes(&read_config(dev)?, config);
            if frames.is_empty() {
                return Ok(());
            }
            for frame in &frames {
                dev.write(frame)?;
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        if changes(&read_config(dev)?, config).is_empty() {
            Ok(())
        } else {
            Err("the mouse did not accept every setting".into())
        }
    })
}

// ── Automatic switching ────────────────────────────────────────────────────

/// Picks the rule for the running games: the one in front, else the current
/// one, else any. Switching windows during a game therefore changes nothing.
fn pick_rule(rules: &[GameRule], running: &[games::Process], front: u32, current: Option<&GameRule>) -> Option<GameRule> {
    let runs = |rule: &&GameRule| running.iter().any(|p| games::belongs_to(&p.path, &rule.path));
    let in_front = |rule: &&GameRule| running.iter().any(|p| p.pid == front && games::belongs_to(&p.path, &rule.path));
    rules
        .iter()
        .find(in_front)
        .or_else(|| rules.iter().filter(runs).find(|r| current.is_some_and(|c| c.path == r.path)))
        .or_else(|| rules.iter().find(runs))
        .cloned()
}

#[derive(Serialize, Clone)]
struct Switched {
    /// None after a game ended and the previous settings are back.
    profile: Option<String>,
    game: Option<String>,
}

/// One check. Returns what changed, or None if there was nothing to do.
fn check_games(store: &SharedStore, missing: &mut u8) -> Result<Option<Switched>, String> {
    let (rules, current, before) = {
        let s = lock(store);
        let rules = if s.data.auto_switch { s.data.rules.clone() } else { Vec::new() };
        (rules, s.active_rule.clone(), s.data.before_game.clone())
    };
    let wanted = if rules.is_empty() {
        None
    } else {
        pick_rule(&rules, &games::running_processes(), games::foreground_pid(), current.as_ref())
    };

    let Some(rule) = wanted else {
        let Some(before) = before else { return Ok(None) };
        *missing = missing.saturating_add(1);
        if !rules.is_empty() && *missing < CLOSED_AFTER {
            return Ok(None);
        }
        apply(&before)?;
        let mut s = lock(store);
        s.active_rule = None;
        s.update(|d| { d.before_game = None; Ok(()) })?;
        return Ok(Some(Switched { profile: None, game: None }));
    };

    *missing = 0;
    if current.as_ref() == Some(&rule) {
        return Ok(None);
    }
    let config = lock(store).config(&rule.profile_id)?;
    if before.is_none() {
        let snapshot = read_mouse()?;
        lock(store).update(|d| { d.before_game = Some(snapshot); Ok(()) })?;
    }
    apply(&config)?;
    let mut s = lock(store);
    let profile = s.data.profiles.iter().find(|p| p.id == rule.profile_id).map(|p| p.name.clone());
    s.active_rule = Some(rule.clone());
    Ok(Some(Switched { profile, game: Some(rule.name) }))
}

/// Runs in the background, so switching also works with the window closed.
pub fn start_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let store = app.state::<SharedStore>();
        let mut missing = 0;
        let mut last_error = String::new();
        loop {
            std::thread::sleep(WATCH_INTERVAL);
            match check_games(&store, &mut missing) {
                Ok(switched) => {
                    last_error.clear();
                    if let Some(switched) = switched {
                        let _ = app.emit_all("profile-switched", switched);
                    }
                }
                // Usually a resting mouse; the next round tries again.
                Err(e) if e != last_error => {
                    eprintln!("automatic profile switch: {e}");
                    last_error = e;
                }
                Err(_) => {}
            }
        }
    });
}

// ── Commands (async, so file and HID access never block the window) ────────

#[derive(Serialize)]
pub struct ProfileInfo {
    id: String,
    name: String,
    settings: DeviceSettings,
}

#[derive(Serialize)]
pub struct Overview {
    profiles: Vec<ProfileInfo>,
    rules: Vec<GameRule>,
    auto_switch: bool,
    active_game: Option<String>,
}

fn overview(s: &Store) -> Overview {
    Overview {
        profiles: s.data.profiles.iter()
            .map(|p| ProfileInfo { id: p.id.clone(), name: p.name.clone(), settings: p.config.settings.clone() })
            .collect(),
        rules: s.data.rules.clone(),
        auto_switch: s.data.auto_switch,
        active_game: s.active_rule.as_ref().map(|r| r.name.clone()),
    }
}

fn clean_name(name: &str) -> Result<String, String> {
    let name: String = name.trim().chars().take(40).collect();
    if name.is_empty() { Err("name must not be empty".into()) } else { Ok(name) }
}

#[tauri::command(async)]
pub fn cmd_profiles(store: State<SharedStore>) -> Overview {
    overview(&lock(&store))
}

/// The profile that matches the mouse right now, ignoring the selected DPI stage.
#[tauri::command(async)]
pub fn cmd_profile_current(store: State<SharedStore>) -> Result<Option<String>, String> {
    let now = read_mouse()?;
    let s = lock(&store);
    Ok(s.data.profiles.iter()
        .find(|p| {
            let mut want = p.config.clone();
            want.settings.active_dpi_stage = now.settings.active_dpi_stage;
            changes(&now, &want).is_empty()
        })
        .map(|p| p.id.clone()))
}

/// Saves the mouse's current settings: as a new profile, or into profile `id`.
#[tauri::command(async)]
pub fn cmd_profile_save(store: State<SharedStore>, id: Option<String>, name: String) -> Result<Overview, String> {
    let name = clean_name(&name)?;
    let config = read_mouse()?;
    let mut s = lock(&store);
    s.update(|d| {
        match id {
            Some(id) => {
                let profile = d.profiles.iter_mut().find(|p| p.id == id).ok_or("profile not found")?;
                profile.config = config;
            }
            None => {
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
                d.profiles.push(Profile { id: now.as_nanos().to_string(), name, config });
            }
        }
        Ok(())
    })?;
    Ok(overview(&s))
}

#[tauri::command(async)]
pub fn cmd_profile_rename(store: State<SharedStore>, id: String, name: String) -> Result<Overview, String> {
    let name = clean_name(&name)?;
    let mut s = lock(&store);
    s.update(|d| {
        d.profiles.iter_mut().find(|p| p.id == id).ok_or("profile not found")?.name = name;
        Ok(())
    })?;
    Ok(overview(&s))
}

#[tauri::command(async)]
pub fn cmd_profile_delete(store: State<SharedStore>, id: String) -> Result<Overview, String> {
    let mut s = lock(&store);
    s.update(|d| {
        d.profiles.retain(|p| p.id != id);
        d.rules.retain(|r| r.profile_id != id);
        Ok(())
    })?;
    Ok(overview(&s))
}

#[tauri::command(async)]
pub fn cmd_profile_apply(store: State<SharedStore>, id: String) -> Result<(), String> {
    let config = lock(&store).config(&id)?;
    apply(&config)
}

/// Assigns a profile to a game, or removes the assignment with `profile_id: null`.
#[tauri::command(async)]
pub fn cmd_set_game_rule(store: State<SharedStore>, name: String, path: String, profile_id: Option<String>) -> Result<Overview, String> {
    let mut s = lock(&store);
    s.update(|d| {
        d.rules.retain(|r| games::normalize(&r.path) != games::normalize(&path));
        if let Some(profile_id) = profile_id {
            if !d.profiles.iter().any(|p| p.id == profile_id) {
                return Err("profile not found".into());
            }
            d.rules.push(GameRule { name, path, profile_id });
        }
        Ok(())
    })?;
    Ok(overview(&s))
}

#[tauri::command(async)]
pub fn cmd_set_auto_switch(store: State<SharedStore>, enabled: bool) -> Result<Overview, String> {
    let mut s = lock(&store);
    s.update(|d| { d.auto_switch = enabled; Ok(()) })?;
    Ok(overview(&s))
}

#[tauri::command(async)]
pub fn cmd_list_games() -> Vec<games::Game> {
    games::installed_games()
}

/// Lets the user pick a program by hand. None if the dialog was cancelled.
#[tauri::command(async)]
pub fn cmd_pick_game() -> Option<games::Game> {
    let file = tauri::api::dialog::blocking::FileDialogBuilder::new().add_filter("exe", &["exe"]).pick_file()?;
    let path = file.to_string_lossy().into_owned();
    Some(games::Game { name: games::exe_name(&path), path, running: false })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::games::Process;
    use crate::protocol::{Lod, PollingRate};

    fn config() -> Config {
        Config {
            settings: DeviceSettings {
                polling_rate: PollingRate::Hz1000, lod: Lod::Mm1, dpi_values: [400, 800, 1600, 3200],
                active_dpi_stage: 1, motion_sync: false, linear_correction: false, waveform_control: false,
                sleep: 12, full_power: 0, work_mode: 1, rage_time: 6, debounce: 8, dpi_led_mode: 1,
                dpi_led_brightness: 5, breathing_speed: 3, fps20k: false, angle_enabled: false, angle: 0,
            },
            buttons: vec![
                ButtonAssignment { slot: 0x60, category: 1, code: 1, modifier: 0 },
                ButtonAssignment { slot: 0x70, category: 1, code: 0x10, modifier: 0 },
            ],
        }
    }

    fn rule(path: &str, profile: &str) -> GameRule {
        GameRule { name: path.into(), path: path.into(), profile_id: profile.into() }
    }

    fn process(pid: u32, path: &str) -> Process {
        Process { pid, path: path.into() }
    }

    #[test]
    fn writes_only_what_differs() {
        assert!(changes(&config(), &config()).is_empty());

        let mut want = config();
        want.settings.dpi_values[2] = 2000;
        want.buttons[1] = ButtonAssignment { slot: 0x70, category: 5, code: 0, modifier: 0x04 };
        let mut expected = vec![protocol::cmd_set_dpi(2, 2000)];
        expected.extend(protocol::cmd_button_keyboard(0x70, 0x04));
        assert_eq!(changes(&config(), &want), expected);
    }

    #[test]
    fn sets_the_work_mode_after_the_polling_rate() {
        let mut want = config();
        want.settings.polling_rate = PollingRate::Hz8000;
        want.settings.work_mode = 0x40;
        assert_eq!(changes(&config(), &want), [
            protocol::cmd_polling_rate(PollingRate::Hz8000),
            protocol::cmd_polling_rate_apply(PollingRate::Hz8000),
            protocol::cmd_work_mode(0x40),
        ]);
    }

    #[test]
    fn ignores_the_angle_while_it_is_off() {
        let mut want = config();
        want.settings.angle = 10;
        assert!(changes(&config(), &want).is_empty());
        want.settings.angle_enabled = true;
        assert_eq!(changes(&config(), &want).len(), 2);
    }

    #[test]
    fn refuses_invalid_values() {
        assert!(validate(&config()).is_ok());
        let mut bad = config();
        bad.settings.dpi_values[0] = 123;
        assert!(validate(&bad).is_err());
        let mut bad = config();
        bad.buttons[0].slot = 0x00;
        assert!(validate(&bad).is_err());
    }

    #[test]
    fn prefers_the_game_in_front_and_keeps_it_when_tabbing_out() {
        let rules = [rule("C:\\A", "a"), rule("C:\\B", "b")];
        let running = [process(1, "C:\\A\\a.exe"), process(2, "C:\\B\\b.exe"), process(3, "C:\\Discord.exe")];
        assert_eq!(pick_rule(&rules, &running, 2, None), Some(rules[1].clone()));
        assert_eq!(pick_rule(&rules, &running, 3, Some(&rules[1])), Some(rules[1].clone()));
        assert_eq!(pick_rule(&rules, &running, 3, None), Some(rules[0].clone()));
        assert_eq!(pick_rule(&rules, &running[2..], 3, Some(&rules[1])), None);
    }

    #[test]
    fn stores_profiles_and_survives_a_broken_file() {
        let dir = std::env::temp_dir().join(format!("ipi-profiles-test-{}", std::process::id()));
        let file = dir.join("profiles.json");
        let mut store = Store::load(file.clone());
        store.update(|d| {
            d.profiles.push(Profile { id: "1".into(), name: "FPS".into(), config: config() });
            d.before_game = Some(config());
            Ok(())
        }).unwrap();
        assert!(store.update(|d| -> Result<(), String> { d.profiles.clear(); Err("no".into()) }).is_err());

        let loaded = Store::load(file.clone());
        assert_eq!(loaded.data.profiles[0].name, "FPS");
        assert!(changes(&config(), &loaded.config("1").unwrap()).is_empty());
        assert!(loaded.data.before_game.is_some());

        std::fs::write(&file, "{ broken").unwrap();
        assert!(Store::load(file.clone()).data.profiles.is_empty());
        assert!(file.with_extension("broken.json").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Needs the mouse: changes DPI stage 4, checks it, and restores everything.
    #[test]
    #[ignore]
    fn round_trip_on_the_real_mouse() {
        let before = read_mouse().unwrap();
        let mut other = before.clone();
        other.settings.dpi_values[3] = if before.settings.dpi_values[3] == 3000 { 3050 } else { 3000 };
        let changed = apply(&other).and_then(|_| read_mouse());
        let restored = apply(&before).and_then(|_| read_mouse());
        assert!(changes(&changed.unwrap(), &other).is_empty());
        assert!(changes(&restored.unwrap(), &before).is_empty());
    }
}
