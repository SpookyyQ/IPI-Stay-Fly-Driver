import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Moon, Minus, MonitorPlay, Square, X, Wifi, WifiOff } from 'lucide-react'
import { appWindow } from '@tauri-apps/api/window'
import { ipc, StatusInfo } from '../lib/ipc'
import ThemePicker from './ThemePicker'
import BackgroundPicker from './BackgroundPicker'
import { BackgroundId } from '../lib/backgrounds'

interface Props {
  status: StatusInfo
  demoMode: boolean
  onDemoModeChange: (enabled: boolean) => void
  background: BackgroundId
  onBackgroundChange: (id: BackgroundId) => void
  wallpaper: string | null
  onWallpaperChange: (dataUrl: string | null) => void
}

export default function TopBar({
  status,
  demoMode,
  onDemoModeChange,
  background,
  onBackgroundChange,
  wallpaper,
  onWallpaperChange,
}: Props) {
  const { t } = useTranslation()
  const [openMenu, setOpenMenu] = useState<'background' | 'theme' | null>(null)

  return (
    <header
      className="theme-topbar relative z-40 h-12 flex items-center justify-between gap-4 overflow-visible border-b border-white/10 px-5 shadow-lg shadow-black/15 backdrop-blur-xl select-none"
    >
      <div className="absolute inset-0 z-0" data-tauri-drag-region />

      <div className="absolute left-1/2 z-10 -translate-x-1/2 select-none pointer-events-none" data-tauri-drag-region>
        <span className="text-xl font-black italic tracking-tight text-white">IPI</span>
      </div>

      <div className="relative z-10 flex items-center gap-3 text-sm" data-tauri-drag-region>
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[.06] px-3 py-1.5">
          <span className="flex items-center gap-1.5">
            {demoMode ? (
              <MonitorPlay size={15} className="text-accent" />
            ) : status.connected ? (
              <Wifi size={15} className="text-emerald-300" />
            ) : status.asleep ? (
              <Moon size={15} className="text-amber-300" />
            ) : (
              <WifiOff size={15} className="text-red-300" />
            )}
            {demoMode ? t('topbar.demo') : status.connected ? t('topbar.connected') : status.asleep ? t('topbar.asleep') : t('topbar.disconnected')}
          </span>

        </div>

        {!demoMode && status.asleep && <p className="text-xs text-white/55">{t('topbar.asleepHint')}</p>}

        {!status.connected && status.last_error && (
          <p className="max-w-[28vw] truncate text-xs text-red-200" title={status.last_error}>
            {status.last_error}
          </p>
        )}
      </div>

      <div className="relative z-20 flex items-center gap-1">
        <button
          onClick={() => onDemoModeChange(!demoMode)}
          className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
            demoMode
              ? 'bg-accent/15 text-accent ring-1 ring-accent/40'
              : 'text-white/50 hover:bg-white/[.08] hover:text-white'
          }`}
          title={t('topbar.demoMode')}
        >
          <MonitorPlay size={14} />
          <span>{t('topbar.demo')}</span>
        </button>
        <BackgroundPicker
          background={background}
          onBackgroundChange={onBackgroundChange}
          hasWallpaper={!!wallpaper}
          onWallpaperChange={onWallpaperChange}
          open={openMenu === 'background'}
          onOpenChange={next => setOpenMenu(next ? 'background' : null)}
        />
        <ThemePicker
          open={openMenu === 'theme'}
          onOpenChange={next => setOpenMenu(next ? 'theme' : null)}
        />
        <button
          onClick={() => appWindow.minimize()}
          title={t('topbar.minimize')}
          aria-label={t('topbar.minimize')}
          className="grid h-8 w-8 place-items-center rounded-lg text-white/50 transition hover:bg-white/[.08] hover:text-white"
        >
          <Minus size={14} />
        </button>
        <button
          onClick={() => appWindow.toggleMaximize()}
          title={t('topbar.maximize')}
          aria-label={t('topbar.maximize')}
          className="grid h-8 w-8 place-items-center rounded-lg text-white/50 transition hover:bg-white/[.08] hover:text-white"
        >
          <Square size={12} />
        </button>
        <button
          onClick={() => ipc.hideMain()}
          title={t('topbar.close')}
          aria-label={t('topbar.close')}
          className="grid h-8 w-8 place-items-center rounded-lg text-white/50 transition hover:bg-red-500/80 hover:text-white"
        >
          <X size={14} />
        </button>
      </div>
    </header>
  )
}
