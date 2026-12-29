import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { MoveHorizontal, RotateCcw, X } from 'lucide-react'
import mouseImage from '../assets/fly-pro-top.png'
import Slider from './ui/Slider'
import Stepper from './ui/Stepper'
import Switch from './ui/Switch'
import {
  AngleSign, MIN_ERROR, SwipeMeasurement, correctedAngle, judgeCheck, loadSign, saveSign,
} from '../lib/angleCalibration'

const TICKS = [-45, -30, -15, 0, 15, 30, 45]
const CENTER = { x: 210, y: 262 }
const RADIUS = 196

interface Props {
  enabled: boolean
  angle: number
  disabled: boolean
  demoMode: boolean
  angleSnapping: boolean
  onEnabledChange: (enabled: boolean) => void
  onAngleChange: (angle: number) => void
  /** Writes immediately and resolves to false if the mouse did not accept it. */
  onApply: (enabled: boolean, angle: number) => Promise<boolean>
  onClose: () => void
}

type Step = 'idle' | 'measure' | 'check'

const formatAngle = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}°`

function point(deg: number, r: number) {
  const rad = (deg * Math.PI) / 180
  return { x: CENTER.x + r * Math.sin(rad), y: CENTER.y - r * Math.cos(rad) }
}

function arc(from: number, to: number) {
  const [a, b] = from < to ? [from, to] : [to, from]
  const start = point(a, RADIUS)
  const end = point(b, RADIUS)
  return `M ${start.x} ${start.y} A ${RADIUS} ${RADIUS} 0 0 1 ${end.x} ${end.y}`
}

export default function SensorAngleDialog({
  enabled, angle, disabled, demoMode, angleSnapping, onEnabledChange, onAngleChange, onApply, onClose,
}: Props) {
  const { t } = useTranslation()
  const [sign, setSign] = useState<AngleSign | null>(loadSign)
  const [step, setStep] = useState<Step>('idle')
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('')
  const padRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<(() => void) | null>(null)

  const shown = enabled ? angle : 0
  const turn = shown * (sign ?? 1)
  const running = step !== 'idle'
  const locked = disabled || running

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (cancelRef.current) cancelRef.current()
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => () => cancelRef.current?.(), [])

  /** Resolves to the measured error, or null when cancelled. NaN = not horizontal. */
  const measure = () => new Promise<number | null>(resolve => {
    const swipe = new SwipeMeasurement()
    let wasLocked = document.pointerLockElement !== null
    setProgress(0)

    const finish = (result: number | null) => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('pointerlockchange', onLock)
      cancelRef.current = null
      resolve(result)
    }
    const onMove = (e: MouseEvent) => {
      swipe.add(e.movementX, e.movementY)
      setProgress(swipe.progress)
      if (swipe.done) finish(swipe.error ?? NaN)
    }
    // Escape releases the pointer, which counts as cancelling.
    const onLock = () => {
      if (document.pointerLockElement) wasLocked = true
      else if (wasLocked) finish(null)
    }
    cancelRef.current = () => finish(null)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('pointerlockchange', onLock)
  })

  const calibrate = async () => {
    const before = { enabled, angle }
    const base = enabled ? angle : 0
    setMessage('')
    setStep('measure')
    // Locking the pointer keeps the screen edges from cutting swipes short.
    try { await padRef.current?.requestPointerLock() } catch { /* works without */ }

    const run = async (): Promise<string> => {
      const first = await measure()
      if (first === null) return t('angle.cancelled')
      if (Number.isNaN(first)) return t('angle.notHorizontal')
      if (Math.abs(first) < MIN_ERROR) return t('angle.alreadyGood')

      const target = correctedAngle(base, first, sign ?? 1)
      if (!(await onApply(true, target))) return ''
      // A virtual mouse cannot react, so there is nothing to check in demo mode.
      if (sign !== null || demoMode) return t('angle.done', { angle: formatAngle(target) })

      setStep('check')
      const second = await measure()
      const verdict = second === null || Number.isNaN(second) ? 'unclear' : judgeCheck(first, second)
      if (verdict === 'unclear') {
        await onApply(before.enabled, before.angle)
        return second === null ? t('angle.cancelled') : t('angle.unclear')
      }
      const found: AngleSign = verdict === 'ok' ? 1 : -1
      const final = correctedAngle(base, first, found)
      if (final !== target && !(await onApply(true, final))) return ''
      saveSign(found)
      setSign(found)
      return t('angle.done', { angle: formatAngle(final) })
    }

    const result = await run()
    if (document.pointerLockElement) document.exitPointerLock()
    setStep('idle')
    setMessage(result)
  }

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-6 text-white" onClick={() => !running && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('advanced.angleTitle')}
        onClick={e => e.stopPropagation()}
        className="relative grid max-h-full w-full max-w-[52rem] grid-cols-[19rem_minmax(0,1fr)] overflow-y-auto rounded-2xl border border-white/10 bg-[#101012] shadow-2xl"
      >
        <div className="border-r border-white/10 bg-white/[.03] p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-semibold">{t('advanced.angleTitle')}</p>
              <p className="mt-1 text-xs text-white/55">{t('advanced.angleDesc')}</p>
            </div>
            <Switch checked={enabled} onChange={onEnabledChange} disabled={locked} />
          </div>

          <div className="mb-4 mt-6 flex items-center justify-between">
            <p className="text-sm">{t('advanced.angleLabel')}</p>
            <Stepper
              onIncrease={() => onAngleChange(angle + 1)}
              onDecrease={() => onAngleChange(angle - 1)}
              canIncrease={angle < 45}
              canDecrease={angle > -45}
              increaseLabel={t('angle.increase')}
              decreaseLabel={t('angle.decrease')}
              disabled={locked || !enabled}
            >
              {formatAngle(angle)}
            </Stepper>
          </div>
          <Slider min={-45} max={45} value={angle} onChange={onAngleChange} disabled={locked || !enabled} />
          <div className="mt-2 flex justify-between text-xs text-white/45"><span>−45°</span><span>0°</span><span>+45°</span></div>
          <button
            onClick={() => onAngleChange(0)}
            disabled={locked || !enabled || angle === 0}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-white/[.07] py-2 text-sm transition enabled:hover:bg-white/[.12] disabled:opacity-40"
          >
            <RotateCcw size={14} />{t('angle.reset')}
          </button>

          <div className="mt-6 border-t border-white/10 pt-5">
            <p className="text-sm font-semibold">{t('angle.calibrationTitle')}</p>
            <p className="mb-3 mt-1 text-xs text-white/55">{t('angle.calibrationDesc')}</p>
            <button
              onClick={calibrate}
              disabled={locked || angleSnapping}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent py-2 text-sm font-semibold text-black transition enabled:hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MoveHorizontal size={15} />{t('angle.start')}
            </button>
            {angleSnapping && <p className="mt-2 text-xs text-amber-400/90">{t('angle.snappingOn')}</p>}
            <p className="mt-3 min-h-[2rem] text-xs text-accent" aria-live="polite">{message}</p>
          </div>
        </div>

        <div ref={padRef} className="relative flex flex-col items-center justify-center p-4">
          <button onClick={onClose} disabled={running} aria-label={t('topbar.close')} className="absolute right-3 top-3 z-10 rounded-lg p-2 text-white/60 transition enabled:hover:bg-white/10 disabled:opacity-0">
            <X size={18} />
          </button>
          <svg viewBox="0 0 420 460" className="w-full max-w-[26rem]" aria-hidden="true">
            {TICKS.slice(1).map((to, i) => (
              <path key={to} d={arc(TICKS[i] + 1, to - 1)} fill="none" stroke="currentColor" strokeWidth="8" opacity=".16" />
            ))}
            {shown !== 0 && <path d={arc(0, turn)} fill="none" stroke="currentColor" strokeWidth="8" className="text-accent" />}
            {TICKS.map(v => {
              const p = point(v * (sign ?? 1), RADIUS + 22)
              return <text key={v} x={p.x} y={p.y + 5} textAnchor="middle" fontSize="13" fill="currentColor" opacity={v === 0 ? 0.9 : 0.55}>{formatAngle(v)}</text>
            })}
            <g style={{ transform: `rotate(${turn}deg)`, transformOrigin: `${CENTER.x}px ${CENTER.y}px`, transition: 'transform .2s ease' }}>
              <image href={mouseImage} x={CENTER.x - 165} y={CENTER.y - 165} width="330" height="330" />
              <line x1={CENTER.x} x2={CENTER.x} y1={CENTER.y - RADIUS + 8} y2={CENTER.y + 178} stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 5" className="text-accent" />
            </g>
          </svg>
          <p className="text-sm text-white/55"><span className="mr-1 text-xl font-black text-white">{formatAngle(shown)}</span>{t('angle.current')}</p>

          {running && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#101012]/90 p-8 text-center">
              <MoveHorizontal size={44} className="animate-pulse text-accent" />
              <p className="text-lg font-semibold">{t(step === 'check' ? 'angle.stepCheck' : 'angle.stepMeasure')}</p>
              <p className="max-w-xs text-sm text-white/65">{t('angle.stepHint')}</p>
              <div className="h-2 w-56 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-accent" style={{ width: `${progress * 100}%` }} />
              </div>
              <p className="text-xs text-white/45">{t('angle.escHint')}</p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
