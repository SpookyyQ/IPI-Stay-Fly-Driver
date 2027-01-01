import { invoke } from '@tauri-apps/api/tauri'

export interface DeviceSettings {
  polling_rate: PollingRate
  lod: Lod
  dpi_values: [number, number, number, number]
  active_dpi_stage: number
  motion_sync: boolean
  linear_correction: boolean
  waveform_control: boolean
  sleep: number
  full_power: number
  work_mode: number
  rage_time: number // 10 s units
  debounce: number
  dpi_led_mode: number // 0=off, 1=solid, 2=breathing
  dpi_led_brightness: number // 0-10 UI level
  breathing_speed: number // 1-5
  fps20k: boolean
  angle_enabled: boolean
  angle: number // -45..45
}

export interface ButtonAssignment {
  slot: number
  category: number
  code: number
  modifier: number
}

export interface HidDeviceInfo {
  vendor_id: number
  product_id: number
  product_string: string | null
  manufacturer_string: string | null
}

export interface WindowsMouseSettings {
  scroll_lines: number | null // null = one page per notch
  pointer_speed: number // 1-20
}

export interface StatusInfo {
  connected: boolean
  /** Receiver answers, mouse does not: resting or switched off. */
  asleep: boolean
  battery_percent: number
  raw_status: string
  raw_battery: string
  last_error: string
}

export type PollingRate = 'Hz125' | 'Hz250' | 'Hz500' | 'Hz1000' | 'Hz2000' | 'Hz4000' | 'Hz8000'
export type Lod = 'Mm07' | 'Mm1' | 'Mm2'
export type DpiLedMode = 'Off' | 'Solid' | 'Breathing'

export const ipc = {
  getStatus: () => invoke<StatusInfo>('cmd_status'),
  setDpiStage: (stage: number) => invoke<void>('cmd_set_dpi_stage', { stage }),
  setDpiValue: (stage: number, dpi: number) => invoke<void>('cmd_set_dpi_value', { stage, dpi }),
  setDpiLedMode: (mode: DpiLedMode) => invoke<void>('cmd_set_dpi_led_mode', { mode }),
  setDpiLedBrightness: (brightness: number) => invoke<void>('cmd_set_dpi_led_brightness', { brightness }),
  setBreathingSpeed: (speed: number) => invoke<void>('cmd_set_breathing_speed', { speed }),
  setSleep: (sleep: number) => invoke<void>('cmd_set_sleep', { sleep }),
  setWorkMode: (mode: number) => invoke<void>('cmd_set_work_mode', { mode }),
  setDebounce: (ms: number) => invoke<void>('cmd_set_debounce', { ms }),
  setWorkingMode: (mode: number) => invoke<void>('cmd_set_working_mode', { mode }),
  setRageTime: (value: number) => invoke<void>('cmd_set_rage_time', { value }),
  setLongDistance: (enabled: boolean) => invoke<void>('cmd_set_long_distance', { enabled }),
  setFps20k: (enabled: boolean) => invoke<void>('cmd_set_fps20k', { enabled }),
  setReceiverLed: (mode: number) => invoke<void>('cmd_set_receiver_led', { mode }),
  setPollingRate: (rate: PollingRate) => invoke<void>('cmd_set_polling_rate', { rate }),
  setLod: (lod: Lod) => invoke<void>('cmd_set_lod', { lod }),
  setLinearCorrection: (enabled: boolean) => invoke<void>('cmd_set_linear_correction', { enabled }),
  setWaveformControl: (enabled: boolean) => invoke<void>('cmd_set_waveform_control', { enabled }),
  setMotionSync: (enabled: boolean) => invoke<void>('cmd_set_motion_sync', { enabled }),
  setAngle: (enabled: boolean, angle: number) => invoke<void>('cmd_set_angle', { enabled, angle }),
  readWindowsMouse: () => invoke<WindowsMouseSettings>('cmd_read_windows_mouse'),
  setScrollLines: (lines: number | null) => invoke<void>('cmd_set_scroll_lines', { lines }),
  setPointerSpeed: (speed: number) => invoke<void>('cmd_set_pointer_speed', { speed }),
  listHidDevices: () => invoke<HidDeviceInfo[]>('cmd_list_hid_devices'),
  factoryReset: () => invoke<void>('cmd_factory_reset'),
  resetButtons: () => invoke<void>('cmd_reset_buttons'),
  setButton: (slot: number, code: number) => invoke<void>('cmd_set_button', { slot, code }),
  setButtonKey: (slot: number, keycode: number) => invoke<void>('cmd_set_button_key', { slot, keycode }),
  readButtons: () => invoke<ButtonAssignment[]>('cmd_read_buttons'),
  readSettings: () => invoke<DeviceSettings>('cmd_read_settings'),
  sendRaw: (hexFrame: string) => invoke<string>('cmd_raw', { hexFrame }),
  showMain: () => invoke<void>('cmd_show_main'),
  hideMain: () => invoke<void>('cmd_hide_main'),
  quit: () => invoke<void>('cmd_quit'),
}
