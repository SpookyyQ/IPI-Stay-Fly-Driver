//! Windows-wide mouse settings (wheel scroll amount and pointer speed).
//! These belong to Windows, not to the mouse, and need no HID access.

use std::ffi::c_void;

const SPI_GETWHEELSCROLLLINES: u32 = 0x0068;
const SPI_SETWHEELSCROLLLINES: u32 = 0x0069;
const SPI_GETMOUSESPEED: u32 = 0x0070;
const SPI_SETMOUSESPEED: u32 = 0x0071;
/// Persist to the user profile and tell running programs about the change.
const SPIF_UPDATE_AND_NOTIFY: u32 = 0x01 | 0x02;
/// Special line count meaning "scroll one page at a time".
const WHEEL_PAGESCROLL: u32 = u32::MAX;

#[link(name = "user32")]
extern "system" {
    fn SystemParametersInfoW(action: u32, ui_param: u32, pv_param: *mut c_void, flags: u32) -> i32;
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct WindowsMouseSettings {
    /// Lines per wheel notch, or null when scrolling whole pages.
    pub scroll_lines: Option<u32>,
    pub pointer_speed: u32,
}

fn last_error(what: &str, ok: i32) -> Result<(), String> {
    if ok != 0 {
        Ok(())
    } else {
        Err(format!("{what}: {}", std::io::Error::last_os_error()))
    }
}

fn get_u32(action: u32, what: &str) -> Result<u32, String> {
    let mut value: u32 = 0;
    // SAFETY: both GET actions used here write exactly one 32-bit integer.
    let ok = unsafe { SystemParametersInfoW(action, 0, (&mut value as *mut u32).cast(), 0) };
    last_error(what, ok).map(|_| value)
}

fn check_lines(lines: Option<u32>) -> Result<u32, String> {
    match lines {
        None => Ok(WHEEL_PAGESCROLL),
        Some(n) if (1..=100).contains(&n) => Ok(n),
        Some(n) => Err(format!("scroll lines {n} out of range (1-100)")),
    }
}

fn check_speed(speed: u32) -> Result<u32, String> {
    if (1..=20).contains(&speed) {
        Ok(speed)
    } else {
        Err(format!("pointer speed {speed} out of range (1-20)"))
    }
}

// The setters notify every top-level window, including ours, and wait for the
// answer. `async` keeps them off the main thread so that cannot block the UI.

#[tauri::command(async)]
pub fn cmd_read_windows_mouse() -> Result<WindowsMouseSettings, String> {
    let lines = get_u32(SPI_GETWHEELSCROLLLINES, "read scroll lines")?;
    Ok(WindowsMouseSettings {
        scroll_lines: (lines != WHEEL_PAGESCROLL).then_some(lines),
        pointer_speed: get_u32(SPI_GETMOUSESPEED, "read pointer speed")?,
    })
}

#[tauri::command(async)]
pub fn cmd_set_scroll_lines(lines: Option<u32>) -> Result<(), String> {
    let lines = check_lines(lines)?;
    // SAFETY: this action takes its value in ui_param and ignores the pointer.
    let ok = unsafe {
        SystemParametersInfoW(SPI_SETWHEELSCROLLLINES, lines, std::ptr::null_mut(), SPIF_UPDATE_AND_NOTIFY)
    };
    last_error("set scroll lines", ok)
}

#[tauri::command(async)]
pub fn cmd_set_pointer_speed(speed: u32) -> Result<(), String> {
    let speed = check_speed(speed)?;
    // SAFETY: this action expects the value itself in place of the pointer and
    // never dereferences it.
    let ok = unsafe {
        SystemParametersInfoW(SPI_SETMOUSESPEED, 0, speed as usize as *mut c_void, SPIF_UPDATE_AND_NOTIFY)
    };
    last_error("set pointer speed", ok)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_scroll_lines_range() {
        assert_eq!(check_lines(Some(3)), Ok(3));
        assert_eq!(check_lines(None), Ok(WHEEL_PAGESCROLL));
        assert!(check_lines(Some(0)).is_err());
        assert!(check_lines(Some(101)).is_err());
    }

    #[test]
    fn test_pointer_speed_range() {
        assert_eq!(check_speed(1), Ok(1));
        assert_eq!(check_speed(20), Ok(20));
        assert!(check_speed(0).is_err());
        assert!(check_speed(21).is_err());
    }

    /// Writes the user's current values back, so nothing changes. Ignored by
    /// default because it touches real Windows settings.
    #[test]
    #[ignore]
    fn test_write_back_current_values() {
        let before = cmd_read_windows_mouse().unwrap();
        cmd_set_scroll_lines(before.scroll_lines).unwrap();
        cmd_set_pointer_speed(before.pointer_speed).unwrap();
        println!("{before:?}");
        assert_eq!(cmd_read_windows_mouse().unwrap(), before);
    }
}
