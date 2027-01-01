use crate::device::{with_device, Device};
use crate::protocol::{self, DpiLedMode, Lod, PollingRate};
use serde::{Deserialize, Serialize};
use tauri::Manager;

/// Bring the main window back from the system tray and hide the tray flyout.
#[tauri::command]
pub fn cmd_show_main(app: tauri::AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    if let Some(t) = app.get_window("tray") {
        let _ = t.hide();
    }
}

/// Send the main window to the system tray. The title bar's X must use this:
/// `appWindow.close()` destroys the window without a `CloseRequested` event, so
/// the handler in `main.rs` cannot turn it into a hide and nothing is left to reopen.
#[tauri::command]
pub fn cmd_hide_main(app: tauri::AppHandle) -> Result<(), String> {
    let window = app.get_window("main").ok_or("main window is missing")?;
    window.hide().map_err(|e| e.to_string())
}

/// Fully quit the application from the tray flyout.
#[tauri::command]
pub fn cmd_quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[derive(Serialize)]
pub struct StatusInfo {
    pub connected: bool,
    /// The receiver answers but the mouse does not: resting or switched off.
    pub asleep: bool,
    pub battery_percent: u8,
    pub raw_status: String,
    pub raw_battery: String,
    pub last_error: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct DeviceSettings {
    pub polling_rate: PollingRate,
    pub lod: Lod,
    pub dpi_values: [u16; 4],
    pub active_dpi_stage: u8,
    pub motion_sync: bool,
    pub linear_correction: bool,
    pub waveform_control: bool,
    pub sleep: u8,
    pub full_power: u8,   // 0xB5: rage-mode toggle
    pub work_mode: u8,    // 0xB9: 0=low, 1=high, 2=ultra(unverified)
    pub rage_time: u8,    // 0xB7: full-power duration in 10 s units
    pub debounce: u8,     // 0xA9: key debounce in ms
    pub dpi_led_mode: u8, // 0=off (0x52 apply byte), 1=solid, 2=breathing (0x4C)
    pub dpi_led_brightness: u8, // 0-10 UI level, decoded from raw 0-255 (0x4E)
    pub breathing_speed: u8,    // 1-5 (0x50)
    pub fps20k: bool,     // 0xE1
    pub angle_enabled: bool, // 0xBF
    pub angle: i8,        // 0xBD: -45..=45, two's complement
}

#[tauri::command]
pub fn cmd_read_settings() -> Result<DeviceSettings, String> {
    with_device(read_settings)
}

pub fn read_settings(dev: &Device) -> Result<DeviceSettings, String> {
    let b00  = dev.exchange(&protocol::cmd_block_read(0x00))?;
    let b0a  = dev.exchange(&protocol::cmd_block_read(0x0A))?;
    let b14  = dev.exchange(&protocol::cmd_block_read(0x14))?;
    // Read from 0xA9 so the debounce byte is included alongside the
    // capture-confirmed 0xAB/0xAD/0xAF/0xB1 values.
    let ba9  = dev.exchange(&protocol::cmd_block_read(0xA9))?;
    let bb4  = dev.exchange(&protocol::cmd_block_read(0xB4))?;
    // LED (0x4C..0x52), angle (0xBD/0xBF) and FPS20K (0xE1) live at their
    // write ENCAP addresses, matching the layout confirmed for the blocks
    // above. Keep these reads non-fatal so an unexpected reply degrades to
    // defaults instead of failing the whole settings load.
    let b4c  = dev.exchange(&protocol::cmd_block_read(0x4C)).ok();
    let bbd  = dev.exchange(&protocol::cmd_block_read(0xBD)).ok();
    let be1  = dev.exchange(&protocol::cmd_block_read(0xE1)).ok();

    // Each block response: bytes[5..15] are the 10 data bytes at [addr..addr+9]
    let polling_raw = b00[5];
    let lod_raw     = b0a[5]; // addr 0x0A = b0a offset 0

    // DPI values: low byte doubled at slot+0/+1, high bits at slot+2;
    // ((hi << 8 | lo) + 1) * 50 = DPI.
    // Stage 1 at addr 0x0C = b0a offset 2, Stage 2 at 0x10 = offset 6
    let dpi_from = |lo: u8, hi: u8| ((((hi as u16) << 8) | lo as u16) + 1) * 50;
    let dpi1 = dpi_from(b0a[7],  b0a[9]);
    let dpi2 = dpi_from(b0a[11], b0a[13]);
    // Stage 3 at addr 0x14 = b14 offset 0, Stage 4 at 0x18 = offset 4
    let dpi3 = dpi_from(b14[5], b14[7]);
    let dpi4 = dpi_from(b14[9], b14[11]);

    // Block 0xA9: debounce@0xA9=off+0, motion_sync@0xAB=off+2,
    //             sleep@0xAD=off+4, linear@0xAF=off+6, waveform@0xB1=off+8
    let debounce          = ba9[5];        // offset 0  (0xA9)
    let motion_sync       = ba9[7]  != 0; // offset 2  (0xAB)
    let sleep             = ba9[9];        // offset 4  (0xAD) — confirmed by capture
    let linear_correction = ba9[11] != 0; // offset 6  (0xAF)
    let waveform_control  = ba9[13] != 0; // offset 8  (0xB1)

    // Block 0xB4: full_power@0xB5, rage_time@0xB7, work_mode@0xB9
    let full_power = bb4[6];  // offset 1  (0xB5)
    let rage_time  = bb4[8];  // offset 3  (0xB7)
    let work_mode  = bb4[10]; // offset 5  (0xB9): 0=low, 1=high

    // Block 0x4C: led mode@0x4C, brightness@0x4E, breathing speed@0x50,
    // apply/active@0x52 (0 = LED off regardless of mode byte).
    let (dpi_led_mode, dpi_led_brightness, breathing_speed) = match b4c {
        Some(b) => {
            let active = b[11] != 0; // offset 6 (0x52)
            let mode = if active { b[5].clamp(1, 2) } else { 0 };
            let brightness = protocol::raw_to_brightness(b[7]); // offset 2 (0x4E)
            let speed = b[9].clamp(1, 5); // offset 4 (0x50)
            (mode, brightness, speed)
        }
        None => (0, 5, 3),
    };

    // Block 0xBD: angle value@0xBD, angle enable@0xBF
    let (angle_enabled, angle) = match bbd {
        Some(b) => (b[7] != 0, (b[5] as i8).clamp(-45, 45)),
        None => (false, 0),
    };

    let fps20k = be1.map(|b| b[5] != 0).unwrap_or(false);

    // addr 0x04 in block 0x00 = currentDpi index (0-based), matches web driver dpiGear
    let active_stage = b00[9].min(3); // b00[5+4] = addr 0x04

    let polling_rate = parse_polling_rate(polling_raw)
        .ok_or_else(|| format!("unknown polling rate byte 0x{polling_raw:02x}"))?;
    let lod = parse_lod(lod_raw)
        .ok_or_else(|| format!("unknown LOD byte 0x{lod_raw:02x}"))?;

    Ok(DeviceSettings {
        polling_rate,
        lod,
        dpi_values: [dpi1, dpi2, dpi3, dpi4],
        active_dpi_stage: active_stage,
        motion_sync,
        linear_correction,
        waveform_control,
        sleep,
        full_power,
        work_mode,
        rage_time,
        debounce,
        dpi_led_mode,
        dpi_led_brightness,
        breathing_speed,
        fps20k,
        angle_enabled,
        angle,
    })
}

fn parse_polling_rate(val: u8) -> Option<PollingRate> {
    match val {
        0x08 => Some(PollingRate::Hz125),
        0x04 => Some(PollingRate::Hz250),
        0x02 => Some(PollingRate::Hz500),
        0x01 => Some(PollingRate::Hz1000),
        0x10 => Some(PollingRate::Hz2000),
        0x20 => Some(PollingRate::Hz4000),
        0x40 => Some(PollingRate::Hz8000),
        _    => None,
    }
}

fn parse_lod(val: u8) -> Option<Lod> {
    match val {
        0x03 => Some(Lod::Mm07),
        0x01 => Some(Lod::Mm1),
        0x02 => Some(Lod::Mm2),
        _    => None,
    }
}

#[tauri::command]
pub fn cmd_status() -> StatusInfo {
    let status_frame = protocol::cmd_status();
    let battery_frame = protocol::cmd_battery();

    let (raw_status, raw_battery, connected, asleep, battery_percent, last_error) =
        match with_device(|dev| {
            let s = dev.exchange(&status_frame)?;
            // A sleeping mouse never answers the battery query; asking anyway
            // only runs into the read timeout.
            let b = if is_awake(&s) { Some(dev.exchange(&battery_frame)?) } else { None };
            Ok((s, b))
        }) {
            Ok((s, None)) => (
                hex_str(&s),
                String::new(),
                false,
                true,
                last_battery_percent(),
                String::new(),
            ),
            Ok((s, Some(b))) => {
                let pct = stable_battery_percent(&b);
                (
                    hex_str(&s),
                    hex_str(&b),
                    true,
                    false,
                    pct,
                    String::new(),
                )
            }
            Err(err) => {
                // with_device already dropped the cached handle on failure,
                // so the next call re-opens the device.
                eprintln!("cmd_status failed: {err}");
                (String::new(), String::new(), false, false, 0, err)
            }
        };

    StatusInfo { connected, asleep, battery_percent, raw_status, raw_battery, last_error }
}

#[tauri::command]
pub fn cmd_set_dpi_stage(stage: u8) -> Result<(), String> {
    if stage > 3 {
        return Err(format!("DPI stage {stage} out of range (0-3)"));
    }
    let frame = protocol::cmd_select_stage(stage);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_dpi_value(stage: u8, dpi: u16) -> Result<(), String> {
    if stage > 3 {
        return Err(format!("DPI stage {stage} out of range (0-3)"));
    }
    if !(50..=42000).contains(&dpi) || dpi % 50 != 0 {
        return Err(format!("DPI {dpi} out of range (50-42000, step 50)"));
    }
    let frame = protocol::cmd_set_dpi(stage, dpi);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_dpi_led_mode(mode: DpiLedMode) -> Result<(), String> {
    if !protocol::is_verified_dpi_led_mode(mode) {
        return Err(format!("DPI LED mode {mode:?} is not verified and will not be sent"));
    }

    let apply = protocol::cmd_dpi_led_apply(mode);
    with_device(|dev| {
        if let Some(frame) = protocol::cmd_dpi_led_mode(mode) {
            dev.write(&frame)?;
        }
        dev.write(&apply)
    })
}

#[tauri::command]
pub fn cmd_set_polling_rate(rate: PollingRate) -> Result<(), String> {
    if !protocol::is_verified_polling_rate(rate) {
        return Err(format!("polling rate {rate:?} is not verified and will not be sent"));
    }

    let frame = protocol::cmd_polling_rate(rate);
    let apply_frame = protocol::cmd_polling_rate_apply(rate);
    with_device(|dev| {
        dev.write(&frame)?;
        dev.write(&apply_frame)
    })
}

#[tauri::command]
pub fn cmd_set_lod(lod: Lod) -> Result<(), String> {
    if !protocol::is_verified_lod(lod) {
        return Err(format!("LOD {lod:?} is not verified and will not be sent"));
    }

    let frame = protocol::cmd_lod(lod);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_dpi_led_brightness(brightness: u8) -> Result<(), String> {
    let raw = protocol::brightness_to_raw(brightness);
    let frame = protocol::cmd_dpi_led_brightness(raw);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_breathing_speed(speed: u8) -> Result<(), String> {
    let frame = protocol::cmd_breathing_speed(speed);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_linear_correction(enabled: bool) -> Result<(), String> {
    let frame = protocol::cmd_linear_correction(enabled);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_waveform_control(enabled: bool) -> Result<(), String> {
    let frame = protocol::cmd_waveform_control(enabled);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_motion_sync(enabled: bool) -> Result<(), String> {
    let frame = protocol::cmd_motion_sync(enabled);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_sleep(sleep: u8) -> Result<(), String> {
    let frame = protocol::cmd_sleep(sleep);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_work_mode(mode: u8) -> Result<(), String> {
    // 0=low and 1=high are capture-verified; 2=ultra follows the same ENCAP
    // 0xB9 shape and is required for 2000+ Hz polling, so it is allowed but
    // extrapolated rather than captured.
    if mode > 2 {
        return Err(format!("work mode {mode} out of range (0-2)"));
    }
    let frame = protocol::cmd_work_mode(mode);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_debounce(ms: u8) -> Result<(), String> {
    if ms > 20 {
        return Err(format!("debounce {ms} ms out of range (0-20)"));
    }
    let frame = protocol::cmd_debounce(ms);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_working_mode(mode: u8) -> Result<(), String> {
    if mode > 1 {
        return Err(format!("full-power mode {mode} out of range (0-1)"));
    }
    let frame = protocol::cmd_working_mode(mode);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_rage_time(value: u8) -> Result<(), String> {
    let frame = protocol::cmd_rage_time(value);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_long_distance(enabled: bool) -> Result<(), String> {
    let frame = protocol::cmd_long_distance(enabled);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_fps20k(enabled: bool) -> Result<(), String> {
    let frame = protocol::cmd_fps20k(enabled);
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_set_receiver_led(mode: u8) -> Result<(), String> {
    if !(1..=3).contains(&mode) {
        return Err(format!("receiver LED mode {mode} out of range (1-3)"));
    }
    let frame = protocol::cmd_receiver_led(mode);
    with_device(|dev| dev.write(&frame))
}

#[derive(Serialize)]
pub struct HidDeviceInfo {
    pub vendor_id: u16,
    pub product_id: u16,
    pub product_string: Option<String>,
    pub manufacturer_string: Option<String>,
}

#[tauri::command]
pub fn cmd_set_angle(enabled: bool, angle: i8) -> Result<(), String> {
    if !(-45..=45).contains(&angle) {
        return Err(format!("angle {angle} out of range (-45..45)"));
    }
    with_device(|dev| {
        if enabled {
            dev.write(&protocol::cmd_angle_enable(true))?;
            dev.write(&protocol::cmd_angle(angle))
        } else {
            dev.write(&protocol::cmd_angle_enable(false))
        }
    })
}

#[tauri::command]
pub fn cmd_list_hid_devices() -> Result<Vec<HidDeviceInfo>, String> {
    use hidapi::HidApi;
    use std::collections::HashSet;
    let api = HidApi::new().map_err(|e| e.to_string())?;
    let mut seen = HashSet::new();
    let devices = api
        .device_list()
        .filter_map(|info| {
            let key = (info.vendor_id(), info.product_id(),
                       info.product_string().map(str::to_owned));
            if seen.insert(key) {
                Some(HidDeviceInfo {
                    vendor_id: info.vendor_id(),
                    product_id: info.product_id(),
                    product_string: info.product_string().map(str::to_owned),
                    manufacturer_string: info.manufacturer_string().map(str::to_owned),
                })
            } else {
                None
            }
        })
        .collect();
    Ok(devices)
}

#[tauri::command]
pub fn cmd_factory_reset() -> Result<(), String> {
    let frame = protocol::cmd_factory_reset();
    with_device(|dev| dev.write(&frame))
}

#[tauri::command]
pub fn cmd_reset_buttons() -> Result<(), String> {
    let frames = protocol::cmd_buttons_restore_defaults();
    with_device(|dev| {
        for frame in &frames {
            dev.write(frame)?;
        }
        Ok(())
    })
}

#[tauri::command]
pub fn cmd_set_button(slot: u8, code: u8) -> Result<(), String> {
    if !protocol::is_valid_button_slot(slot) {
        return Err(format!("unknown button slot 0x{slot:02x}"));
    }
    if !protocol::is_valid_mouse_action(code) {
        return Err(format!("unsupported mouse action code 0x{code:02x}"));
    }
    let frame = protocol::cmd_button(slot, protocol::ACTION_MOUSE, code, 0x00);
    with_device(|dev| dev.write(&frame))
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct ButtonAssignment {
    pub slot: u8,
    pub category: u8,
    pub code: u8,
    pub modifier: u8,
}

/// Read the current assignment of every physical button slot. The slots live
/// at 0x60..=0x73 (4 bytes each: category, code, modifier, checksum), so two
/// block reads cover all five buttons.
#[tauri::command]
pub fn cmd_read_buttons() -> Result<Vec<ButtonAssignment>, String> {
    with_device(read_buttons)
}

pub fn read_buttons(dev: &Device) -> Result<Vec<ButtonAssignment>, String> {
    let b60 = dev.exchange(&protocol::cmd_block_read(0x60))?; // 0x60..0x69
    let b6a = dev.exchange(&protocol::cmd_block_read(0x6A))?; // 0x6A..0x73

    // Response data starts at byte 5; addr X maps to b[5 + (X - base)].
    let at = |base: u8, block: &[u8; 16], addr: u8| block[5 + (addr - base) as usize];
    let read_slot = |slot: u8| -> ButtonAssignment {
        let field = |offset: u8| {
            let addr = slot + offset;
            if addr <= 0x69 { at(0x60, &b60, addr) } else { at(0x6A, &b6a, addr) }
        };
        ButtonAssignment {
            slot,
            category: field(0),
            code: field(1),
            modifier: field(2),
        }
    };

    Ok(protocol::BUTTON_DEFAULTS
        .iter()
        .map(|&(slot, _)| read_slot(slot))
        .collect())
}

#[tauri::command]
pub fn cmd_set_button_key(slot: u8, keycode: u8) -> Result<(), String> {
    if !protocol::is_valid_button_slot(slot) {
        return Err(format!("unknown button slot 0x{slot:02x}"));
    }
    if keycode == 0 {
        return Err("keycode must not be zero".to_string());
    }
    let frames = protocol::cmd_button_keyboard(slot, keycode);
    with_device(|dev| {
        for frame in &frames {
            dev.write(frame)?;
        }
        Ok(())
    })
}

#[tauri::command]
pub fn cmd_raw(hex_frame: String) -> Result<String, String> {
    let bytes: Vec<u8> = hex_frame
        .split_whitespace()
        .map(|h| u8::from_str_radix(h, 16).map_err(|e| e.to_string()))
        .collect::<Result<_, _>>()?;
    if bytes.len() != 16 {
        return Err(format!("expected 16 bytes, got {}", bytes.len()));
    }
    let frame: [u8; 16] = bytes.try_into().unwrap();
    let resp = with_device(|dev| dev.exchange(&frame))?;
    Ok(hex_str(&resp))
}

fn hex_str(b: &[u8]) -> String {
    b.iter().map(|x| format!("{:02x}", x)).collect::<Vec<_>>().join(" ")
}

/// Last battery level shown and whether the mouse was charging at that time.
/// Shared by the main window and the tray flyout, which both poll the status.
static BATTERY: std::sync::Mutex<Option<(u8, bool)>> = std::sync::Mutex::new(None);

/// A rise (or drop while charging) at least this big is a real change, not the
/// cell voltage recovering because the mouse went idle.
const BATTERY_REAL_JUMP: u8 = 5;

/// byte[5] of the status reply: 1 = mouse reachable, 0 = asleep or switched off
/// (only the receiver answered). Bytes [6..=8] are the device address.
pub fn is_awake(status: &[u8; 16]) -> bool {
    status[5] == 1
}

fn last_battery_percent() -> u8 {
    BATTERY.lock().unwrap_or_else(|e| e.into_inner()).map_or(0, |(pct, _)| pct)
}

fn stable_battery_percent(frame: &[u8; 16]) -> u8 {
    let mut last = BATTERY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((measured, charging)) = parse_battery(frame) {
        *last = Some((smooth_battery(*last, measured, charging), charging));
    }
    // A sleeping mouse may report no voltage; keep showing the last level.
    last.map_or(0, |(pct, _)| pct)
}

/// The level is derived from the cell voltage, which moves with the load. So it
/// may only fall while discharging and only rise while charging.
fn smooth_battery(last: Option<(u8, bool)>, measured: u8, charging: bool) -> u8 {
    match last {
        Some((shown, was_charging)) if was_charging == charging => {
            let wrong_way = if charging { measured < shown } else { measured > shown };
            if wrong_way && measured.abs_diff(shown) < BATTERY_REAL_JUMP {
                shown
            } else {
                measured
            }
        }
        _ => measured,
    }
}

/// Reads (percent, charging) from a 0x04 battery reply, or None without a voltage.
fn parse_battery(frame: &[u8; 16]) -> Option<(u8, bool)> {
    if frame[0] != 0x04 {
        return None;
    }
    // Layout per the official web driver: byte[6] = charging flag, bytes [7..=8]
    // = cell voltage in mV (big-endian), e.g. `04 .. 02 19 00 0e e5` = 3813 mV.
    // byte[5] is a raw level that the driver ignores when a voltage is present.
    let millivolts = u16::from_be_bytes([frame[7], frame[8]]);
    voltage_to_percent(millivolts).map(|pct| (pct, frame[6] == 1))
}

/// Maps a Li-Ion cell voltage (mV) to a charge percentage with the table of the
/// official web driver: one node per 5 %, linear in between. The official table
/// ends at 4080/4110 mV and so shows 100 % long before the cell is full; the two
/// top nodes are stretched so that 100 % means a full 4.2 V cell.
fn voltage_to_percent(mv: u16) -> Option<u8> {
    const CURVE: [u16; 21] = [
        3050, 3420, 3480, 3540, 3600, 3660, 3720, 3760, 3800, 3840, 3880, 3920, 3940, 3960, 3980,
        4000, 4020, 4040, 4060, 4130, 4200,
    ];

    // A 0 mV reading means the device did not report a voltage yet.
    if mv == 0 {
        return None;
    }
    let Some(upper) = CURVE.iter().position(|&node| mv < node) else {
        return Some(100);
    };
    if upper == 0 {
        return Some(0);
    }
    let (lo, hi) = (CURVE[upper - 1], CURVE[upper]);
    let within = f32::from(mv - lo) / f32::from(hi - lo) * 5.0;
    Some(((upper - 1) as f32 * 5.0 + within).round() as u8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_battery_voltage_reply() {
        // Captured from the IPI web driver at 42% battery: 0x0EE5 = 3813 mV.
        let frame = [0x04, 0x00, 0x00, 0x00, 0x02, 0x19, 0x00, 0x0e, 0xe5, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3b];
        assert_eq!(parse_battery(&frame), Some((42, false)));
    }

    #[test]
    fn battery_voltage_curve_matches_anchor_points() {
        // The official driver displayed 77% at 4013 mV; its table gives 78% and
        // the displayed value lags slightly behind.
        assert_eq!(voltage_to_percent(4013), Some(78));
        assert_eq!(voltage_to_percent(3813), Some(42));
        assert_eq!(voltage_to_percent(4300), Some(100));
        assert_eq!(voltage_to_percent(4060), Some(90));
        // Read from a nearly full, resting mouse.
        assert_eq!(voltage_to_percent(4176), Some(98));
        assert_eq!(voltage_to_percent(4200), Some(100));
        assert_eq!(voltage_to_percent(3300), Some(3));
        assert_eq!(voltage_to_percent(3000), Some(0));
    }

    #[test]
    fn rejects_missing_battery_voltage() {
        // A reply with no voltage yet (bytes [7..=8] == 0) is not a valid level.
        let frame = [0x04, 0x00, 0x00, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x88];
        assert_eq!(parse_battery(&frame), None);
    }

    #[test]
    fn battery_does_not_rise_when_the_mouse_goes_idle() {
        assert_eq!(smooth_battery(Some((96, false)), 97, false), 96);
        assert_eq!(smooth_battery(Some((96, false)), 95, false), 95);
    }

    #[test]
    fn battery_follows_real_changes() {
        // First reading, charging, cable plugged/unplugged, charged while closed.
        assert_eq!(smooth_battery(None, 97, false), 97);
        assert_eq!(smooth_battery(Some((60, true)), 61, true), 61);
        assert_eq!(smooth_battery(Some((60, true)), 59, true), 60);
        assert_eq!(smooth_battery(Some((60, false)), 62, true), 62);
        assert_eq!(smooth_battery(Some((60, true)), 57, false), 57);
        assert_eq!(smooth_battery(Some((40, false)), 90, false), 90);
    }

    #[test]
    fn detects_a_sleeping_mouse() {
        // Both captured from the same mouse, before and after it fell asleep.
        let awake = [0x03, 0, 0, 0, 0x01, 0x01, 0x95, 0, 0x3a, 0, 0, 0, 0, 0, 0, 0x79];
        let asleep = [0x03, 0, 0, 0, 0x01, 0x00, 0x95, 0, 0x3a, 0, 0, 0, 0, 0, 0, 0x7a];
        assert!(is_awake(&awake));
        assert!(!is_awake(&asleep));
    }

    #[test]
    fn reads_the_charging_flag() {
        let frame = [0x04, 0x00, 0x00, 0x00, 0x02, 0x19, 0x01, 0x0e, 0xe5, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3a];
        assert_eq!(parse_battery(&frame), Some((42, true)));
    }
}
