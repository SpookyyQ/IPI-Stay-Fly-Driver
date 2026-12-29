import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { BatteryMedium, Gauge, Radio } from 'lucide-react'
import mouseImage from '../../assets/fly-pro-top.png'
import Card from '../ui/Card'
import { ipc, PollingRate, DeviceSettings } from '../../lib/ipc'
import { estimateHours } from '../../lib/battery'
import { formatDuration } from '../../lib/duration'
import { SENSOR_PROFILES, SensorProfile, matchProfile } from '../../lib/sensorProfiles'
import { notifyError } from '../../lib/toast'

const POLLING_OPTIONS: { label: string; value: PollingRate }[] = [
  { label: '125', value: 'Hz125' },
  { label: '250', value: 'Hz250' },
  { label: '500', value: 'Hz500' },
  { label: '1K', value: 'Hz1000' },
  { label: '2K', value: 'Hz2000' },
  { label: '4K', value: 'Hz4000' },
  { label: '8K', value: 'Hz8000' },
]

// Full-power duration, stored in 10 s units.
const RAGE_TIMES = [1, 3, 6, 12, 18, 36, 60, 90]
interface Props {
  connected: boolean
  demoMode?: boolean
  batteryPercent: number
  initialSettings: DeviceSettings | null
}

export default function PerformanceTab({ connected, demoMode = false, batteryPercent, initialSettings }: Props) {
  const { t } = useTranslation()
  const [pollingRate, setPollingRate] = useState<PollingRate>('Hz2000')
  const [workMode, setWorkMode] = useState(1)
  const [fps20k, setFps20k] = useState(false)
  const [workingMode, setWorkingMode] = useState(0)
  const [rageTime, setRageTime] = useState(6)
  // Profile and polling changes are several writes; block new ones meanwhile.
  const [busy, setBusy] = useState(false)

  const isHighPolling = (r: PollingRate) => ['Hz2000', 'Hz4000', 'Hz8000'].includes(r)

  useEffect(() => {
    if (!initialSettings) return
    setPollingRate(initialSettings.polling_rate)
    setWorkMode(initialSettings.work_mode)
    setFps20k(initialSettings.fps20k)
    setWorkingMode(initialSettings.full_power)
    setRageTime(initialSettings.rage_time)
  }, [initialSettings])

  const reportError = (e: unknown) => notifyError(t('errors.applyFailed', { error: String(e) }))

  const applyProfile = async (profile: SensorProfile) => {
    const previous = { workMode, fps20k, workingMode }
    const mode = isHighPolling(pollingRate) ? 2 : profile.workMode
    const fullPower = profile.fullPower ? 1 : 0
    setWorkMode(mode)
    setFps20k(profile.fps20k)
    setWorkingMode(fullPower)
    if (demoMode) return
    setBusy(true)
    try {
      await ipc.setWorkMode(mode)
      await ipc.setFps20k(profile.fps20k)
      await ipc.setWorkingMode(fullPower)
    } catch (e) {
      reportError(e)
      // Some writes may have gone through, so show what the mouse really has.
      const actual = await ipc.readSettings().catch(() => null)
      setWorkMode(actual?.work_mode ?? previous.workMode)
      setFps20k(actual?.fps20k ?? previous.fps20k)
      setWorkingMode(actual?.full_power ?? previous.workingMode)
    } finally {
      setBusy(false)
    }
  }

  const handleRageTime = async (value: number) => {
    const previous = rageTime
    setRageTime(value)
    if (demoMode) return
    try { await ipc.setRageTime(value) } catch (e) { setRageTime(previous); reportError(e) }
  }

  const handlePolling = async (rate: PollingRate) => {
    const previousRate = pollingRate
    const previousMode = workMode
    setPollingRate(rate)
    if (demoMode) {
      if (isHighPolling(rate)) setWorkMode(2)
      else if (workMode === 2) setWorkMode(1)
      return
    }
    setBusy(true)
    try {
      if (isHighPolling(rate)) {
        await ipc.setWorkMode(2)
        setWorkMode(2)
        await ipc.setPollingRate(rate)
      } else {
        await ipc.setPollingRate(rate)
        if (workMode === 2) {
          await ipc.setWorkMode(1)
          setWorkMode(1)
        }
      }
    } catch (e) {
      setPollingRate(previousRate)
      setWorkMode(previousMode)
      reportError(e)
    } finally {
      setBusy(false)
    }
  }

  const power = { pollingRate, workMode, fps20k, fullPower: workingMode === 1 }
  const hours = ([low, high]: [number, number]) => `${low}–${high} h`
  const activeProfile = matchProfile(workMode, fps20k, workingMode === 1)
  const highPolling = isHighPolling(pollingRate)
  const hasBattery = connected && batteryPercent > 0

  return (
    <div className="grid gap-5 lg:min-h-[calc(100vh-8.5rem)] lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className="text-xs uppercase tracking-[.32em] text-accent/80">{t('performance.eyebrow')}</p>
          <h2 className="mt-2 text-3xl font-black tracking-tight">{t('performance.title')}</h2>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center">
          <img
            src={mouseImage}
            alt="IPI STAY FLY"
            draggable={false}
            className="h-[min(48vh,30rem)] w-auto object-contain drop-shadow-[0_24px_48px_rgba(0,0,0,.65)]"
          />
        </div>

        <Card>
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold"><Radio size={15} />{t('performance.pollingRate')}</p>
          <div className="grid grid-cols-7 gap-1 rounded-xl bg-white/[.06] p-1">
            {POLLING_OPTIONS.map(o => (
              <button
                key={o.value}
                onClick={() => handlePolling(o.value)}
                disabled={!connected || busy}
                aria-pressed={pollingRate === o.value}
                className={`rounded-lg py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  pollingRate === o.value ? 'bg-accent text-black' : 'text-white/62 enabled:hover:bg-white/[.09] enabled:hover:text-white'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-white/45">
            <span>{t('performance.pollingDaily')}</span>
            <span>{t('performance.pollingCompetitive')}</span>
          </div>
        </Card>
      </div>

      <div className="flex flex-col gap-5">
        <Card>
          <p className="flex items-center gap-2 text-sm font-semibold"><BatteryMedium size={16} />{t('performance.batteryTitle')}</p>
          <p className="mt-3 text-3xl font-black tabular-nums tracking-tight">
            {hasBattery ? <>≈ {hours(estimateHours(power, batteryPercent))}</> : '–'}
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${hasBattery ? batteryPercent : 0}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-white/62">
            <span>{hasBattery ? `${batteryPercent} %` : '–'}</span>
            <span>{t('performance.batteryFull')}: {hours(estimateHours(power))}</span>
          </div>
          <p className="mt-3 text-xs text-white/45">{t('performance.batteryNote')}</p>
        </Card>

        <Card className="flex-1">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><Gauge size={15} />{t('performance.profileTitle')}</p>
          <div className="space-y-2">
            {SENSOR_PROFILES.map(profile => {
              const active = activeProfile === profile.id
              const locked = profile.id === 'eco' && highPolling
              const mode = highPolling && !locked ? 2 : profile.workMode
              const modeLabel = mode === 0 ? 'lowPower' : mode === 1 ? 'highPerf' : 'ultraPerf'
              const tipId = `profile-tip-${profile.id}`
              const fullCharge = estimateHours({ pollingRate, workMode: mode, fps20k: profile.fps20k, fullPower: profile.fullPower })
              return (
                <div key={profile.id} className="group relative">
                  <button
                    onClick={() => applyProfile(profile)}
                    disabled={!connected || busy || locked}
                    aria-pressed={active}
                    aria-describedby={tipId}
                    className={`w-full rounded-xl px-3 py-3 text-sm font-bold transition disabled:cursor-not-allowed ${
                      active
                        ? 'bg-accent text-black'
                        : 'bg-white/[.07] text-white/78 enabled:hover:bg-white/[.12] disabled:opacity-40'
                    }`}
                  >
                    {t(`performance.profile.${profile.id}`)}
                  </button>
                  <div
                    id={tipId}
                    role="tooltip"
                    className="pointer-events-none invisible absolute bottom-full left-0 z-20 mb-2 w-72 rounded-xl border border-white/15 bg-[#141416] p-4 text-xs opacity-0 shadow-2xl transition-opacity duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 lg:bottom-auto lg:left-auto lg:right-full lg:top-1/2 lg:mb-0 lg:mr-8 lg:-translate-y-1/2"
                  >
                    <p className="text-sm font-semibold">{t(`performance.profile.${profile.id}`)}</p>
                    <p className="mt-1.5 leading-relaxed text-white/70">{t(`performance.profile.${profile.id}Desc`)}</p>
                    <dl className="mt-3 space-y-1 border-t border-white/10 pt-3">
                      {[
                        [t('performance.profile.mode'), t(`performance.${modeLabel}`)],
                        [t('performance.fps20k'), profile.fps20k ? '✓' : '✗'],
                        [t('performance.workingMode'), profile.fullPower ? '✓' : '✗'],
                        // An estimate for a profile that cannot run at this rate would mislead.
                        ...(locked ? [] : [[t('performance.batteryFull'), `≈ ${hours(fullCharge)}`]]),
                      ].map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-4">
                          <dt className="text-white/50">{label}</dt>
                          <dd className="font-semibold">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {locked && <p className="mt-3 text-amber-400/90">{t('performance.profile.ecoLocked')}</p>}
                  </div>
                </div>
              )
            })}
          </div>
          {connected && activeProfile === null && (
            <p className="mt-3 text-xs text-amber-400/90">{t('performance.profile.custom')}</p>
          )}
          {workingMode === 1 && (
            <div className="mt-4 border-t border-white/10 pt-4">
              <p className="mb-2 text-xs text-white/62">{t('performance.workingMode')}: {t('performance.workingModeDuration')}</p>
              <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[.06] p-1">
                {RAGE_TIMES.map(v => (
                  <button
                    key={v}
                    onClick={() => handleRageTime(v)}
                    disabled={!connected}
                    aria-pressed={rageTime === v}
                    className={`rounded-lg py-1.5 text-xs font-bold transition disabled:opacity-40 ${
                      rageTime === v ? 'bg-accent text-black' : 'text-white/62 enabled:hover:bg-white/[.09]'
                    }`}
                  >
                    {formatDuration(v)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
