import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, Lightbulb, Moon, Move, RadioTower, RotateCw, Ruler, Settings2, Timer } from 'lucide-react'
import Card from '../ui/Card'
import Switch from '../ui/Switch'
import ConfirmDialog from '../ConfirmDialog'
import LodControl from '../LodControl'
import SensorAngleDialog from '../SensorAngleDialog'
import WindowsSettings from '../WindowsSettings'
import { ipc, Lod, DeviceSettings } from '../../lib/ipc'
import { formatDuration } from '../../lib/duration'
import { notifyError } from '../../lib/toast'

// Stored in 10 s units.
const SLEEP_TIMES = [3, 6, 12, 18, 30, 120, 150, 180]
const DEBOUNCE_TIMES = [0, 1, 2, 4, 8, 15, 20]
const SAFE_DEBOUNCE_MS = 4 // below this, ask before applying

interface Props {
  connected: boolean
  demoMode?: boolean
  initialSettings: DeviceSettings | null
}

export default function AdvancedTab({ connected, demoMode = false, initialSettings }: Props) {
  const { t } = useTranslation()
  // Receiver LED and long-distance mode are written to the dongle and have no
  // known read-back, so they keep local defaults until changed.
  const [receiverLed, setReceiverLed] = useState(2) // modes: 1=Hz, 2=battery, 3=warning
  const [longDistance, setLongDistance] = useState(false)
  const [sleep, setSleep] = useState(6)
  const [debounce, setDebounce] = useState(8)
  const [pendingDebounce, setPendingDebounce] = useState<number | null>(null)
  const [lod, setLod] = useState<Lod>('Mm07')
  const lodRef = useRef<{ timer: ReturnType<typeof setTimeout>; previous: Lod } | null>(null)
  const [ripple, setRipple] = useState(false)
  const [linearCorrection, setLinearCorrection] = useState(false)
  const [motionSync, setMotionSync] = useState(false)
  const [angleEnabled, setAngleEnabled] = useState(false)
  const [angle, setAngle] = useState(0)
  const [angleOpen, setAngleOpen] = useState(false)
  const angleRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!initialSettings) return
    setSleep(initialSettings.sleep)
    setDebounce(initialSettings.debounce)
    setLod(initialSettings.lod)
    setLinearCorrection(initialSettings.linear_correction)
    setRipple(initialSettings.waveform_control)
    setMotionSync(initialSettings.motion_sync)
    setAngleEnabled(initialSettings.angle_enabled)
    setAngle(initialSettings.angle)
  }, [initialSettings])

  const reportError = (e: unknown) => notifyError(t('errors.applyFailed', { error: String(e) }))

  const handleSleep = async (v: number) => {
    const previous = sleep
    setSleep(v)
    if (demoMode) return
    try { await ipc.setSleep(v) } catch (e) { setSleep(previous); reportError(e) }
  }

  const applyDebounce = async (ms: number) => {
    const previous = debounce
    setPendingDebounce(null)
    setDebounce(ms)
    if (demoMode) return
    try { await ipc.setDebounce(ms) } catch (e) { setDebounce(previous); reportError(e) }
  }

  const handleDebounce = (ms: number) => {
    if (ms === debounce) return
    if (ms < SAFE_DEBOUNCE_MS) setPendingDebounce(ms)
    else applyDebounce(ms)
  }

  const handleMotionSync = async (enabled: boolean) => {
    const previous = motionSync
    setMotionSync(enabled)
    if (demoMode) return
    try { await ipc.setMotionSync(enabled) } catch (e) { setMotionSync(previous); reportError(e) }
  }

  const handleLod = (l: Lod) => {
    // Dragging can cross several steps; only write the one it settles on.
    if (lodRef.current) clearTimeout(lodRef.current.timer)
    const previous = lodRef.current?.previous ?? lod
    setLod(l)
    if (demoMode) return
    const timer = setTimeout(async () => {
      lodRef.current = null
      try { await ipc.setLod(l) } catch (e) { setLod(previous); reportError(e) }
    }, 200)
    lodRef.current = { timer, previous }
  }

  const handleLinearCorrection = async (enabled: boolean) => {
    const previous = linearCorrection
    setLinearCorrection(enabled)
    if (demoMode) return
    try { await ipc.setLinearCorrection(enabled) } catch (e) { setLinearCorrection(previous); reportError(e) }
  }

  const handleWaveformControl = async (enabled: boolean) => {
    const previous = ripple
    setRipple(enabled)
    if (demoMode) return
    try { await ipc.setWaveformControl(enabled) } catch (e) { setRipple(previous); reportError(e) }
  }

  const handleReceiverLed = async (mode: number) => {
    const previous = receiverLed
    setReceiverLed(mode)
    if (demoMode) return
    try { await ipc.setReceiverLed(mode) } catch (e) { setReceiverLed(previous); reportError(e) }
  }

  const handleLongDistance = async (enabled: boolean) => {
    const previous = longDistance
    setLongDistance(enabled)
    if (demoMode) return
    try { await ipc.setLongDistance(enabled) } catch (e) { setLongDistance(previous); reportError(e) }
  }

  const handleAngleEnabled = async (enabled: boolean) => {
    const previous = angleEnabled
    setAngleEnabled(enabled)
    if (demoMode) return
    try { await ipc.setAngle(enabled, angle) } catch (e) { setAngleEnabled(previous); reportError(e) }
  }

  const applyAngle = async (enabled: boolean, val: number) => {
    if (angleRef.current) clearTimeout(angleRef.current)
    const previous = { angleEnabled, angle }
    setAngleEnabled(enabled)
    setAngle(val)
    if (demoMode) return true
    try {
      await ipc.setAngle(enabled, val)
      return true
    } catch (e) {
      setAngleEnabled(previous.angleEnabled)
      setAngle(previous.angle)
      reportError(e)
      return false
    }
  }

  const handleAngle = (val: number) => {
    setAngle(val)
    if (demoMode || !angleEnabled) return
    if (angleRef.current) clearTimeout(angleRef.current)
    angleRef.current = setTimeout(async () => {
      try { await ipc.setAngle(true, val) } catch (e) { reportError(e) }
    }, 150)
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs uppercase tracking-[.32em] text-accent/80">{t('advanced.eyebrow')}</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight">{t('advanced.title')}</h2>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
      <Card className="xl:col-span-2">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-sm font-semibold"><Moon size={16} />{t('performance.sleepTimer')}</p>
          {/* Older versions allowed any value, so show one that has no button. */}
          {!SLEEP_TIMES.includes(sleep) && <p className="text-sm font-semibold text-accent">{formatDuration(sleep)}</p>}
        </div>
        <p className="mb-4 mt-1 text-xs text-white/55">{t('performance.sleepTimerDesc')}</p>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[.06] p-1 sm:grid-cols-8">
          {SLEEP_TIMES.map(v => (
            <button
              key={v}
              onClick={() => handleSleep(v)}
              disabled={!connected}
              aria-pressed={sleep === v}
              className={`rounded-lg px-2 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                sleep === v ? 'bg-accent text-black' : 'text-white/62 enabled:hover:bg-white/[.09] enabled:hover:text-white'
              }`}
            >
              {formatDuration(v)}
            </button>
          ))}
        </div>
      </Card>

      <div className="flex flex-col gap-5">
      <Card>
        <LodControl value={lod} onChange={handleLod} disabled={!connected} />
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-sm font-semibold"><Timer size={16} />{t('performance.debounce')}</p>
          {!DEBOUNCE_TIMES.includes(debounce) && <p className="text-sm font-semibold text-accent">{debounce} ms</p>}
        </div>
        <p className="mb-4 mt-1 text-xs text-white/55">{t('performance.debounceDesc')}</p>
        <div className="grid grid-cols-7 gap-1 rounded-xl bg-white/[.06] p-1">
          {DEBOUNCE_TIMES.map(ms => (
            <button
              key={ms}
              onClick={() => handleDebounce(ms)}
              disabled={!connected}
              aria-pressed={debounce === ms}
              className={`whitespace-nowrap rounded-lg py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                debounce === ms ? 'bg-accent text-black' : 'text-white/62 enabled:hover:bg-white/[.09] enabled:hover:text-white'
              }`}
            >
              {ms} ms
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><Lightbulb size={16} />{t('advanced.receiverLed')}</p>
        <div className="flex gap-3">
          {([1, 2, 3] as const).map(mode => (
            <label key={mode} className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="receiver-led"
                checked={receiverLed === mode}
                onChange={() => handleReceiverLed(mode)}
                disabled={!connected}
                className="accent-accent"
              />
              <span className="text-sm">
                {mode === 1 ? t('advanced.receiverLedHz') : mode === 2 ? t('advanced.receiverLedBattery') : t('advanced.receiverLedWarning')}
              </span>
            </label>
          ))}
        </div>
      </Card>
      </div>

      <div className="flex flex-col gap-3">
        {([
          ['motionSync', Move, motionSync, handleMotionSync],
          ['linear', Ruler, linearCorrection, handleLinearCorrection],
          ['ripple', Activity, ripple, handleWaveformControl],
          ['longDistance', RadioTower, longDistance, handleLongDistance],
        ] as const).map(([key, Icon, value, onChange]) => (
          <Card key={key} className="flex items-center justify-between gap-6">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold"><Icon size={16} />{t(`performance.${key}`)}</p>
              <p className="mt-1.5 text-xs text-white/55">{t(`performance.${key}Desc`)}</p>
              {key === 'longDistance' && <p className="mt-1 text-xs text-amber-400/80">{t('performance.longDistanceWarn')}</p>}
            </div>
            <Switch checked={value} onChange={onChange} disabled={!connected} />
          </Card>
        ))}

      <Card className="flex items-center justify-between gap-6">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <RotateCw size={16} />{t('advanced.angleTitle')}
            {angleEnabled && <span className="tabular-nums text-accent">{angle > 0 ? `+${angle}` : angle}°</span>}
          </p>
          <p className="mt-1.5 text-xs text-white/55">{t('advanced.angleDesc')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button
            onClick={() => setAngleOpen(true)}
            disabled={!connected}
            aria-label={t('angle.open')}
            title={t('angle.open')}
            className="rounded-lg border border-white/10 bg-white/[.05] p-2 transition enabled:hover:bg-white/[.12] disabled:opacity-40"
          >
            <Settings2 size={16} />
          </button>
          <Switch checked={angleEnabled} onChange={handleAngleEnabled} disabled={!connected} />
        </div>
      </Card>
      </div>
      </div>

      <WindowsSettings demoMode={demoMode} />

      {angleOpen && (
        <SensorAngleDialog
          enabled={angleEnabled}
          angle={angle}
          disabled={!connected}
          demoMode={demoMode}
          angleSnapping={linearCorrection}
          onEnabledChange={handleAngleEnabled}
          onAngleChange={handleAngle}
          onApply={applyAngle}
          onClose={() => setAngleOpen(false)}
        />
      )}

      {pendingDebounce !== null && (
        <ConfirmDialog
          title={t('performance.debounceWarnTitle')}
          message={t('performance.debounceWarn', { ms: pendingDebounce })}
          confirmLabel={t('performance.debounceWarnConfirm')}
          cancelLabel={t('other.cancel')}
          onConfirm={() => applyDebounce(pendingDebounce)}
          onCancel={() => setPendingDebounce(null)}
        />
      )}
    </div>
  )
}
