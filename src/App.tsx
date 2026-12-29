import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import Sidebar from './components/Sidebar'
import type { Tab } from './components/Sidebar'
import TopBar from './components/TopBar'
import DpiTab from './components/tabs/DpiTab'
import PerformanceTab from './components/tabs/PerformanceTab'
import LightningTab from './components/tabs/LightningTab'
import ButtonsTab from './components/tabs/ButtonsTab'
import AdvancedTab from './components/tabs/AdvancedTab'
import ConfigsTab from './components/tabs/ConfigsTab'
import OtherTab from './components/tabs/OtherTab'
import HomeTab from './components/tabs/HomeTab'
import DevPanel from './components/DevPanel'
import BackgroundLayer from './components/BackgroundLayer'
import Toasts from './components/Toasts'
import UpdateBanner from './components/UpdateBanner'
import { ipc, StatusInfo, DeviceSettings } from './lib/ipc'
import { notifyError, notifyOk } from './lib/toast'
import type { ConfigSwitched } from './lib/configs'
import { listen } from '@tauri-apps/api/event'
import {
  BackgroundId,
  BG_STORAGE_KEY,
  BG_WALLPAPER_KEY,
  getStoredBackground,
  getStoredWallpaper,
} from './lib/backgrounds'

const DEMO_STATUS: StatusInfo = {
  connected: true,
  asleep: false,
  battery_percent: 87,
  raw_status: 'demo',
  raw_battery: 'demo',
  last_error: '',
}

const DEMO_SETTINGS: DeviceSettings = {
  polling_rate: 'Hz2000',
  lod: 'Mm07',
  dpi_values: [400, 800, 1600, 5600],
  active_dpi_stage: 1,
  motion_sync: true,
  linear_correction: false,
  waveform_control: false,
  sleep: 6,
  full_power: 0,
  work_mode: 2, // matches the 2000 Hz polling rate above
  rage_time: 6,
  debounce: 8,
  dpi_led_mode: 1,
  dpi_led_brightness: 5,
  breathing_speed: 3,
  fps20k: false,
  angle_enabled: false,
  angle: 0,
}

export default function App() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('home')
  const [demoMode, setDemoMode] = useState(false)
  const [status, setStatus] = useState<StatusInfo>({
    connected: false,
    asleep: false,
    battery_percent: 0,
    raw_status: '',
    raw_battery: '',
    last_error: '',
  })
  const [settings, setSettings] = useState<DeviceSettings | null>(null)
  const [revision, setRevision] = useState(0)
  const [devOpen, setDevOpen] = useState(false)
  const [background, setBackground] = useState<BackgroundId>(() => getStoredBackground())
  const [wallpaper, setWallpaper] = useState<string | null>(() => getStoredWallpaper())

  useEffect(() => {
    try {
      localStorage.setItem(BG_STORAGE_KEY, background)
    } catch {
      // Persisting the preference is best-effort; ignore quota errors.
    }
  }, [background])

  useEffect(() => {
    try {
      if (wallpaper) localStorage.setItem(BG_WALLPAPER_KEY, wallpaper)
      else localStorage.removeItem(BG_WALLPAPER_KEY)
    } catch {
      // A too-large wallpaper must not crash the app; it just won't persist.
      notifyError(t('errors.wallpaperTooLarge'))
    }
  }, [wallpaper, t])

  const changeDemoMode = (enabled: boolean) => {
    setDemoMode(enabled)
    // Forget the virtual mouse, so the next poll counts as a fresh connection
    // and loads the real settings instead of keeping the demo values.
    if (!enabled) setStatus(prev => ({ ...prev, connected: false, asleep: false, battery_percent: 0 }))
  }

  const pollStatus = useCallback(async () => {
    if (demoMode) {
      setStatus(DEMO_STATUS)
      setSettings(DEMO_SETTINGS)
      return
    }

    try {
      const s = await ipc.getStatus()
      setStatus(prev => {
        if (!prev.connected && s.connected) {
          ipc.readSettings().then(setSettings).catch(() => {})
        }
        return {
          ...s,
          // keep last known battery if we get a 0 while still connected
          battery_percent: (s.connected && s.battery_percent === 0 && prev.battery_percent > 0)
            ? prev.battery_percent
            : s.battery_percent,
        }
      })
    } catch (e) {
      setStatus(prev => ({ ...prev, connected: false, asleep: false, last_error: String(e) }))
    }
  }, [demoMode])

  useEffect(() => {
    pollStatus()
    if (demoMode) return
    // Poll faster while the mouse rests, so waking it shows up right away.
    const id = setInterval(pollStatus, status.asleep ? 1500 : 5000)
    return () => clearInterval(id)
  }, [demoMode, pollStatus, status.asleep])

  // The mouse got other settings than the tabs show, so read them again.
  const reloadFromMouse = useCallback(() => {
    if (demoMode) return
    ipc.readSettings().then(setSettings).catch(() => {})
    setRevision(r => r + 1)
  }, [demoMode])

  useEffect(() => {
    const unlisten = listen<ConfigSwitched>('profile-switched', ({ payload }) => {
      reloadFromMouse()
      notifyOk(payload.profile
        ? t('configs.switched', { name: payload.profile, game: payload.game })
        : t('configs.restored'))
    })
    return () => { unlisten.then(stop => stop()).catch(() => {}) }
  }, [reloadFromMouse, t])

  useEffect(() => {
    if (demoMode && devOpen) setDevOpen(false)
  }, [demoMode, devOpen])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (demoMode) return
      if (e.ctrlKey && e.shiftKey && e.key === 'D') setDevOpen(v => !v)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [demoMode])

  return (
    <div className={`atk-shell flex h-screen w-screen overflow-hidden text-white ${demoMode ? 'demo-shell' : ''}`}>
      <div className="atk-ribbon" />
      <BackgroundLayer mode={background} wallpaper={wallpaper} />
      {tab !== 'home' && <Sidebar activeTab={tab} onTabChange={setTab} status={status} />}
      <div className="flex flex-col flex-1 overflow-hidden">
        <TopBar
          status={status}
          demoMode={demoMode}
          onDemoModeChange={changeDemoMode}
          background={background}
          onBackgroundChange={setBackground}
          wallpaper={wallpaper}
          onWallpaperChange={setWallpaper}
        />
        {demoMode && (
          <div className="demo-mode-banner">
            <span className="demo-mode-dot" />
            <span>{t('topbar.demoModeTag')}</span>
            <span className="font-semibold text-white/68">{t('topbar.demoBanner')}</span>
          </div>
        )}
        <main className="relative flex-1 overflow-y-auto p-7">
          <div className="tab-switcher">
            <div className={`tab-panel ${tab === 'home' ? 'tab-panel-active' : ''}`}>
              <HomeTab status={status} demoMode={demoMode} onNavigate={setTab} onRefresh={pollStatus} />
            </div>
            <div className={`tab-panel ${tab === 'buttons' ? 'tab-panel-active' : ''}`}>
              <ButtonsTab connected={status.connected} demoMode={demoMode} revision={revision} />
            </div>
            <div className={`tab-panel ${tab === 'dpi' ? 'tab-panel-active' : ''}`}>
              <DpiTab connected={status.connected} demoMode={demoMode} initialSettings={settings} />
            </div>
            <div className={`tab-panel ${tab === 'lightning' ? 'tab-panel-active' : ''}`}>
              <LightningTab connected={status.connected} demoMode={demoMode} initialSettings={settings} />
            </div>
            <div className={`tab-panel ${tab === 'performance' ? 'tab-panel-active' : ''}`}>
              <PerformanceTab connected={status.connected} demoMode={demoMode} batteryPercent={status.battery_percent} initialSettings={settings} />
            </div>
            <div className={`tab-panel ${tab === 'advanced' ? 'tab-panel-active' : ''}`}>
              <AdvancedTab connected={status.connected} demoMode={demoMode} initialSettings={settings} />
            </div>
            <div className={`tab-panel ${tab === 'configs' ? 'tab-panel-active' : ''}`}>
              <ConfigsTab active={tab === 'configs'} connected={status.connected} demoMode={demoMode} demoSettings={DEMO_SETTINGS} revision={revision} onApplied={reloadFromMouse} />
            </div>
            <div className={`tab-panel ${tab === 'other' ? 'tab-panel-active' : ''}`}>
              <OtherTab onReset={() =>
                demoMode
                  ? Promise.resolve()
                  : ipc.factoryReset()
                      .then(() => ipc.readSettings())
                      .then(setSettings)
                      .catch(e => notifyError(t('errors.applyFailed', { error: String(e) })))
              } />
            </div>
          </div>
        </main>
      </div>
      {devOpen && <DevPanel onClose={() => setDevOpen(false)} />}
      <Toasts />
      <UpdateBanner />
    </div>
  )
}
