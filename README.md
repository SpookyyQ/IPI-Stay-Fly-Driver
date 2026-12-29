# IPI STAY FLY Driver

![IPI STAY FLY Driver home screen](Pics/home.png)

Open-source desktop driver for the **IPI STAY FLY** wireless gaming mouse.  
Built as a fast native Windows app with Tauri, React and Rust, it replaces the closed web driver with a local configuration tool for DPI, latency, wireless behavior and advanced sensor options.

## Why This Exists

This project was started because the official web driver is hard to find, only available in Chinese, and clearly not designed with users outside China in mind. The goal is to make IPI mouse configuration more accessible for the western market through an open, local and understandable desktop app.

Support for more devices depends on community help. If you own a related mouse such as the **IPI FLOAT 88**, **QI Pro** or another IPI-compatible model, protocol captures, USB/HID identifiers and testing feedback are very welcome.

[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=for-the-badge&logo=windows&logoColor=white)](#requirements)
[![Tauri](https://img.shields.io/badge/Tauri-1.5-24C8DB?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=111)](https://react.dev)
[![License](https://img.shields.io/badge/License-MIT-f5b95b?style=for-the-badge)](LICENSE)

## Highlights

- Native Windows app for the IPI STAY FLY
- Device detection with connected-state overview
- Four DPI stages from 50 to 42,000 DPI
- Polling rates from 125 Hz up to 8,000 Hz
- Sleep timer, debounce, lift-off distance and work mode controls
- Advanced wireless and sensor behavior, including receiver LED, long-distance mode, full power mode and 20K FPS scan rate
- Hardware-free demo mode with a virtual mouse for exploring the UI
- Saved configs with automatic switching per game
- Sensor angle adjustment with automatic calibration
- Simple selectable color themes
- Multi-language interface with German, English, Spanish, Mexican Spanish, French, Italian, Polish, Portuguese and Simplified Chinese
- No account, no cloud dependency, no telemetry

## Interface

### Demo Mode

The top bar includes a **Demo** button. When enabled, the app spawns a virtual IPI STAY FLY so users can open the device card, navigate through every configuration tab and try the interface without owning or connecting the mouse.

Demo mode is clearly marked with a banner and badge inside the app. While it is active, hardware polling and all HID write/read calls are disabled, so changing settings only affects the local demo state and never sends commands to a real device.

![Demo mode with virtual mouse active](Pics/demo.png)

### Themes

The app includes a small theme picker in the top bar. Themes currently change the accent color, selected navigation state, headings, control highlights and other UI accents. Available themes are **Stay Fly Gold**, **Cyber Mint**, **Ice Blue**, **Crimson Pro**, **Violet Pulse** and **Monochrome**.

### Languages

The language selector is available in the sidebar and uses a dropdown so more translations can be added later. Current languages are:

| Language | Locale |
| --- | --- |
| German | `de` |
| English | `en` |
| Spanish | `es` |
| Mexican Spanish | `es-MX` |
| French | `fr` |
| Italian | `it` |
| Polish | `pl` |
| Portuguese | `pt` |
| Simplified Chinese | `zh` |

## Screenshots

### Button Assignment

Remap every physical button (left, right, middle and both side buttons) to any standard mouse action, with a one-click **Restore Default** to return to the factory mapping.

![Button assignment screen](Pics/remapper.png)

### Sensor Tuning

Configure four DPI stages and tune every stage in precise 50 DPI steps.

![DPI settings screen](Pics/DPI.png)

### Latency Control

Choose the polling rate and one of four sensor profiles (Power saving, Standard, Competitive, Endgame) and see a rough estimate of the remaining battery life.

![Performance settings screen](Pics/Performance.png)

### Device Behavior

Control sleep timer, debounce time, lift-off distance, motion options, receiver LED behavior, long-distance mode and the sensor angle.

![Advanced settings screen](Pics/advanced.png)

> [!NOTE]
> **Recently implemented**
>
> - **Battery level**: the battery percentage is now read from the device. The mouse reports its cell voltage, which is mapped to a charge percentage through a Li-Ion discharge curve.
> - **Button remapping**: the buttons tab now applies real changes to the mouse. Each physical button (left, right, middle, and both side buttons) can be reassigned to any standard mouse action, and **Restore Default** puts every button back to its factory mapping.
>
> Still in progress: non-mouse button actions (DPI shortcuts, keyboard keys and macros) are not exposed yet.

## Supported Hardware

| Field | Value |
| --- | --- |
| Mouse | IPI STAY FLY |
| Vendor ID | `0x3554` |
| Product ID | `0xF517` |
| Sensor | PixArt PAW3950 |
| DPI range | 50 - 42,000 DPI |
| Polling rate | 125 / 250 / 500 / 1000 / 2000 / 4000 / 8000 Hz |
| Switches | Omron mechanical |
| Weight | 48 g +/- 2 g |
| Connectivity | 2.4 GHz wireless, Bluetooth, USB wired |
| Battery | 300 mAh |
| Chip | Nordic 54L15 |

## Tech Stack

| Layer | Technology |
| --- | --- |
| Desktop shell | [Tauri 1.5](https://tauri.app) |
| Frontend | [React 18](https://react.dev), TypeScript, Vite |
| Styling | [Tailwind CSS](https://tailwindcss.com) |
| Native backend | Rust |
| HID access | [`hidapi`](https://crates.io/crates/hidapi) |
| Localization | [`i18next`](https://www.i18next.com) |

## Requirements

- Windows 10 or Windows 11
- WebView2 runtime
- [Node.js 20+](https://nodejs.org)
- [Rust](https://rustup.rs)
- Visual Studio Build Tools 2022 with the **Desktop development with C++** workload

Windows 11 usually includes WebView2 already. On Windows 10, install it from Microsoft if the app cannot start.

> **Note on releases:** the prebuilt binaries are not code-signed, so Windows SmartScreen may warn on first launch ("More info" → "Run anyway").

## Auto-Update

Since v1.5.0 the app checks GitHub Releases on startup and offers a one-click **Install & restart** when a newer version is available. Updates are signed with a Tauri updater keypair and verified against the public key embedded in the app before installing — GitHub Releases is the only backend.

The self-update applies to the installed app (NSIS setup or MSI). The portable exe shows the update notice too; installing from it switches to the installed version. Manual downloads remain available on the [releases page](https://github.com/SpookyyQ/IPI-Stay-Fly-Driver/releases).

## Getting Started

```sh
git clone https://github.com/SpookyyQ/IPI-Stay-Fly-Driver.git
cd IPI-Stay-Fly-Driver
npm install
npm run tauri dev
```

## Build

```sh
npm run tauri build
```

The generated installer and release files are written to:

```txt
src-tauri/target/release/bundle/
```

## Protocol Notes

The app communicates with the mouse through reverse-engineered HID frames.

- Frame size: 16 bytes
- Report ID: `8`
- Global checksum:

```txt
byte[0] = (0x4D - sum(byte[2..=15])) & 0xFF
```

Implemented commands and captured protocol tests live in [`src-tauri/src/protocol.rs`](src-tauri/src/protocol.rs).

## Tests

```sh
cd src-tauri
cargo test
```

## Developer Panel

Press **Ctrl+Shift+D** while the app is running to open the raw HID frame panel. This is useful for protocol exploration and debugging device communication.

## Roadmap

- Additional lighting options
- More captured protocol frames for unverified device features
- Packaged public releases

## Contributing

Pull requests and protocol captures are welcome. If you own an IPI STAY FLY and can verify unimplemented settings, open an issue with device details, app version and captured USB/HID behavior where possible.

## License

This project is licensed under the [MIT License](LICENSE).
