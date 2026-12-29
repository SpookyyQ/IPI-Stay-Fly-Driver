import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MousePointer2, ScrollText } from 'lucide-react'
import Card from './ui/Card'
import Slider from './ui/Slider'
import Stepper from './ui/Stepper'
import { ipc } from '../lib/ipc'
import { notifyError } from '../lib/toast'

const MAX_LINES = 100
const DEFAULT_LINES = 3
const DEFAULT_SPEED = 10

/** Windows-wide mouse settings; they work without the mouse being connected. */
export default function WindowsSettings({ demoMode = false }: { demoMode?: boolean }) {
  const { t } = useTranslation()
  const [lines, setLines] = useState(DEFAULT_LINES)
  const [byPage, setByPage] = useState(false)
  const [speed, setSpeed] = useState(DEFAULT_SPEED)
  const [loaded, setLoaded] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    try {
      const s = await ipc.readWindowsMouse()
      setByPage(s.scroll_lines === null)
      if (s.scroll_lines !== null) setLines(s.scroll_lines)
      setSpeed(s.pointer_speed)
      setLoaded(true)
    } catch {
      setLoaded(false)
    }
  }, [])

  useEffect(() => {
    if (demoMode) return
    load()
    // The values can also be changed in the Windows settings meanwhile.
    const onFocus = () => { if (!timer.current) load() }
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
  }, [demoMode, load])

  // Only write the value the user settles on, then fall back to the real one on error.
  const write = (fn: () => Promise<void>) => {
    if (demoMode) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      timer.current = null
      try { await fn() } catch (e) {
        notifyError(t('errors.applyFailed', { error: String(e) }))
        load()
      }
    }, 200)
  }

  const applyScroll = (page: boolean, count: number) => {
    setByPage(page)
    setLines(count)
    write(() => ipc.setScrollLines(page ? null : count))
  }

  const applySpeed = (v: number) => {
    setSpeed(v)
    write(() => ipc.setPointerSpeed(v))
  }

  const disabled = !demoMode && !loaded
  const option = (active: boolean) =>
    `flex min-h-[3.75rem] items-center gap-3 rounded-xl border px-3 py-2 transition ${
      active ? 'border-accent bg-accent/10' : 'border-white/10 bg-white/[.04] hover:border-white/25'
    } ${disabled ? 'opacity-40' : 'cursor-pointer'}`

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card>
        <p className="flex items-center gap-2 text-sm font-semibold"><ScrollText size={16} />{t('windows.scrollTitle')}</p>
        <p className="mb-4 mt-1 text-xs text-white/55">{t('windows.note')}</p>
        <div className="grid gap-2 sm:grid-cols-[3fr_2fr]">
          <div className={`${option(!byPage)} justify-between`}>
            <label className="flex flex-1 cursor-[inherit] items-center gap-3 text-sm">
              <input type="radio" name="win-scroll" className="accent-accent" checked={!byPage} disabled={disabled} onChange={() => applyScroll(false, lines)} />
              {t('windows.scrollLines')}
            </label>
            <Stepper
              onIncrease={() => applyScroll(false, lines + 1)}
              onDecrease={() => applyScroll(false, lines - 1)}
              canIncrease={lines < MAX_LINES}
              canDecrease={lines > 1}
              increaseLabel={t('windows.moreLines')}
              decreaseLabel={t('windows.fewerLines')}
              disabled={disabled || byPage}
            >
              {lines}
            </Stepper>
          </div>
          <label className={`${option(byPage)} text-sm`}>
            <input type="radio" name="win-scroll" className="accent-accent" checked={byPage} disabled={disabled} onChange={() => applyScroll(true, lines)} />
            {t('windows.scrollPage')}
          </label>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-sm font-semibold"><MousePointer2 size={16} />{t('windows.speedTitle')}</p>
          <p className="text-sm font-semibold tabular-nums">{speed} / 20</p>
        </div>
        <p className="mb-5 mt-1 text-xs text-white/55">{t('windows.note')} {t('windows.speedHint')}</p>
        <Slider min={1} max={20} value={speed} onChange={applySpeed} disabled={disabled} />
      </Card>
    </div>
  )
}
