# Changelog

All notable changes to the IPI STAY FLY Driver are documented in this file.

## [1.6.1] - 2027-01-01

### Fixed

- **"Open Software" in the tray did nothing.** The X in the title bar destroyed
  the main window instead of hiding it, so neither the tray menu nor a click on
  the tray icon could bring it back.
- **The app no longer runs twice.** Starting it again brings the running copy to
  the front, even from the tray. Two copies used to access the mouse and switch
  configs at the same time.

## [1.6.0] - 2026-12-29

### Added

- **Configs.** Save the mouse's settings (DPI, performance, advanced, lighting,
  buttons) under a name and switch between them.
- **Automatic switching per game.** Finds installed games from Steam, Epic, Riot,
  Ubisoft, GOG and Windows' own game list; any other exe can be chosen by hand.
  An assigned game loads its config on start, and the previous settings return
  afterwards. Works from the tray.
- **Sensor angle window.** Shows the mouse at the chosen angle and can calibrate
  it automatically from a few left/right swipes.
- **Windows mouse settings.** Scroll wheel amount (lines or whole page) and
  pointer speed can be changed in the Advanced tab. They change Windows, not
  the mouse.

### Changed

- **New Performance tab.** Shows the mouse with polling rate, an estimated
  remaining battery life and four sensor profiles (Power saving, Standard,
  Competitive, Endgame). They replace the separate work mode, 20K FPS and full
  power controls, which allowed contradictory combinations. Hovering a profile
  shows exactly what it sets. Sleep timer, debounce, lift-off distance, angle snapping,
  ripple control and motion sync moved to the Advanced tab, where every
  switch now has an icon and a short explanation.
- Lift-off distance now uses a slider with a stepper and a live illustration.
  It snaps to the three heights the mouse supports (0.7, 1 and 2 mm).
- Sleep timer is now picked from eight presets (30 s to 30 min) instead of a
  slider.
- Debounce time is now picked from seven presets (0 to 20 ms), and values below
  4 ms ask for confirmation because they can cause double clicks.
- Reworded unclear or misleading German translations.

### Fixed

- **Full power duration showed the wrong unit.** The mouse stores it in 10 s
  units, so the option labelled "6s" was really 1 minute.
- **Battery level no longer jumps up when the mouse goes idle.** It now only
  rises while charging, and follows the official driver's voltage table up to
  90 %. Above that it is stretched so 100 % means a full cell.
- Keyboard keys assigned to a button other than the right one were stored in the
  right button's memory.
- A resting mouse is shown as "Resting" with its last battery level instead of
  "Disconnected", and no longer causes read timeouts on every status check.
- Leaving demo mode with a mouse connected kept showing the demo values instead
  of loading the real settings.

## [1.5.1] - 2026-09-22

### Fixed

- **Wired USB connection not detected.** The mouse enumerates under a
  different USB product id (0xF515) when connected directly via cable
  instead of through the 2.4GHz receiver (0xF517). Device lookup now
  matches both, so the app finds/opens the mouse when plugged in wired.
  Credit to [Cruzbb88](https://github.com/Cruzbb88/IPI-Stay-Fly-Driver)
  for identifying the wired product id.

## [1.5.0] - 2026-07-02

### Added

- **Auto-updater with GitHub Releases as the only source.** The app checks
  `releases/latest/download/latest.json` on startup and shows an
  "Install & restart" banner (localized in all 9 languages) when a newer
  version exists. Updates are cryptographically signed (Tauri updater
  keypair) and verified against the public key baked into the app before
  installing — no server involved, just GitHub Releases.
- The release workflow now builds the signed update bundle
  (`*.nsis.zip` + `.sig`) and generates/uploads `latest.json` automatically
  on every tagged release.

### Notes

- Only the *installed* app (NSIS setup or MSI) can self-update; the portable
  exe shows the update banner, and installing from it switches to the
  installed version.
- Apps older than 1.5.0 have no updater and must update manually one last time.

## [1.4.0] - 2026-07-02

Full-project review release: every finding from a top-to-bottom audit of the driver was fixed.

### Fixed — protocol / hardware communication

- **DPI writes now target the correct stage slot.** `cmd_set_dpi` previously ignored the stage argument and always wrote to stage 4's config address (`0x18`); changing DPI for stages 1–3 modified stage 4 instead. Each stage now writes to its own slot (`0x0C + 4 × stage`), matching the layout the driver itself reads back.
- **DPI writes now compute the inner checksum instead of hardcoding `0x77`.** Byte 8 of the DPI frame is the same `0x55 − payload` block-write checksum used by button remapping; it was hardcoded to the one captured value, so any DPI other than 5600 sent an invalid frame. All DPI values now produce a correct checksum (verified against the original capture).
- **DPI values above 12800 no longer silently truncate.** The raw DPI encoding (`dpi/50 − 1`) overflows one byte above 12800; the high bits are now carried in byte 7 (and decoded on read-back) instead of being cut off, so e.g. 42000 DPI no longer writes as 3650 DPI. Values above 12800 are extrapolated from the encoding and marked as such in the code.
- **Late HID replies can no longer be attributed to the wrong command.** Pending input reports are drained before every write/read exchange, so a response that arrives after a timeout is discarded instead of being parsed as the next command's reply.
- **Unplug/replug now recovers immediately.** Any failed command drops the cached device handle so the next call re-opens the device; previously only the 5-second status poll did this, so writes could keep failing for up to 5 s after reconnecting.
- **Input validation on all write commands.** DPI stage (0–3), DPI value (50–42000, step 50), debounce (0–20 ms), work mode (0–2), full-power mode (0–1), receiver LED mode (1–3) and angle (−45…45) are validated before any frame is sent to the mouse.

### Fixed — demo mode & connection handling

- **Button remapping no longer sends real HID writes in demo mode.** The Buttons tab was the only tab not wired to demo mode / connection state; it now skips hardware calls in demo mode (as the README promises) and disables its controls when no mouse is connected.
- **The hidden tray flyout no longer polls the hardware forever.** The tray window polled the mouse every 3 seconds even when it had never been opened (and even in demo mode); it now only polls while actually visible and refreshes immediately when shown.
- **"Connect" in the Add Device dialog now refreshes the UI immediately.** It previously fired a status query whose result was thrown away, so the device card didn't update until the next 5-second poll.

### Fixed — UI state & error handling

- **Settings are read back from the mouse everywhere.** The Lighting tab (LED mode, brightness, breathing speed), Advanced tab (full-power mode, rage-time duration, 20K FPS, angle snapping) and the debounce slider previously showed hardcoded defaults after every restart; they now hydrate from the device. Button mappings are also read back from the mouse (new `cmd_read_buttons` command), so the Buttons tab reflects the real assignments after a restart.
- **You can actually type a DPI value now.** The DPI number field clamped/normalized on every keystroke (typing "8" on the way to "800" instantly became 50); it now keeps your raw input while editing and commits on Enter or blur.
- **Hardware write failures are no longer silent.** Every settings handler used an empty `catch {}`; failures now show an error toast, and discrete controls (switches, radios, polling rate, LOD, buttons) roll back to their previous state so the UI never claims a setting the mouse didn't accept.
- **Angle-snapping slider writes are debounced.** Dragging the slider fired one HID write per tick; it now settles for 150 ms before writing.
- **Oversized custom wallpapers can no longer white-screen the app.** `localStorage` quota errors while persisting the wallpaper (or theme/background preferences) are caught; the wallpaper simply won't persist and a toast explains why.
- **Removed the dead "Diff Capture" feature from the developer panel.** It never recorded anything — the capture buffer had no writer — so the UI was removed rather than shipping a broken tool.

### Fixed — internationalization

- Added the missing `buttons.keyboardKey` translation to es, es-MX, fr, it, pl, pt and zh (it previously fell back to English).
- Translated every hardcoded English string: section headers ("Sensor tuning", "Latency control", "Device behavior", …), the demo-mode banner and badge, the Buttons tab (button names, action names, "Restore Default", save/restore status messages), the entire Angle Snapping card, the Add Device dialog, the tray flyout, the background picker (including animation names), window-control tooltips, and error toasts — in all 9 languages.
- Removed the now-unused developer-panel capture strings and the obsolete `buttons.placeholder` string from all locales. All locales are verified to have identical key sets (144 keys).

### Security & robustness

- **Content Security Policy enabled.** The Tauri webview previously ran with `csp: null`; a restrictive CSP now applies as defense-in-depth (relevant because the `cmd_raw` dev command can send arbitrary HID frames).
- Documented in the README that release binaries are unsigned (Windows SmartScreen will warn) and that the app has no auto-updater.

### Added

- `cmd_read_buttons` Tauri command: reads the live button-slot assignments (category/code/modifier per physical button) from the mouse.
- Extended `cmd_read_settings`: now also returns debounce, DPI LED mode/brightness, breathing speed, 20K FPS, and angle-snapping state.
- Toast notification system for surfacing hardware errors.
- 8 new protocol unit tests (stage addressing, inner checksum, high-DPI encoding); 72 total, all capture-anchored tests still pass.
