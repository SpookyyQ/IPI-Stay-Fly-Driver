import { ArrowUpFromLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Slider from './ui/Slider'
import Stepper from './ui/Stepper'
import { Lod } from '../lib/ipc'

// The firmware only knows these three heights; the slider snaps to them.
const LOD_STEPS: { value: Lod; mm: number }[] = [
  { value: 'Mm07', mm: 0.7 },
  { value: 'Mm1', mm: 1 },
  { value: 'Mm2', mm: 2 },
]

const SURFACE_Y = 66

interface Props { value: Lod; onChange: (lod: Lod) => void; disabled?: boolean }

export default function LodControl({ value, onChange, disabled = false }: Props) {
  const { t, i18n } = useTranslation()
  const index = Math.max(0, LOD_STEPS.findIndex(s => s.value === value))
  const { mm } = LOD_STEPS[index]
  const format = (v: number) => v.toLocaleString(i18n.language)
  const select = (i: number) => {
    const step = LOD_STEPS[i]
    if (step && i !== index) onChange(step.value)
  }
  const lift = mm * 12 // exaggerated so the steps are visible

  return (
    <div className="flex items-center gap-5">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-semibold"><ArrowUpFromLine size={16} />{t('performance.lod')}</p>
        <p className="mb-4 mt-1 text-xs text-white/55">{t('performance.lodDesc')}</p>
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <Slider min={0} max={LOD_STEPS.length - 1} value={index} onChange={select} disabled={disabled} />
            <div className="mt-2 flex justify-between text-xs text-white/45">
              {LOD_STEPS.map(s => <span key={s.value}>{format(s.mm)}</span>)}
            </div>
          </div>
          <Stepper
            onIncrease={() => select(index + 1)}
            onDecrease={() => select(index - 1)}
            canIncrease={index < LOD_STEPS.length - 1}
            canDecrease={index > 0}
            increaseLabel={t('performance.lodIncrease')}
            decreaseLabel={t('performance.lodDecrease')}
            disabled={disabled}
          >
            {format(mm)} <span className="font-normal text-white/55">mm</span>
          </Stepper>
        </div>
      </div>

      <svg viewBox="0 0 120 76" className="hidden w-32 shrink-0 sm:block" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <g className="transition-transform duration-200" style={{ transform: `translateY(${-lift}px)` }}>
          <path d="M24 64 C17 63 15 58 19 54 C27 46 43 38 62 38 C83 38 99 46 102 56 C103 61 100 64 95 64 Z" />
          <path d="M18 56 C31 57 40 55 48 51 C57 47 68 47 76 52 C83 56 93 57 102 56" opacity=".6" />
          <path d="M29 47 C29 42 36 39 40 42" />
          <path d="M48 51 C46 47 47 43 51 39" opacity=".6" />
        </g>
        <g className="text-accent">
          <line x1="60" x2="60" y1={SURFACE_Y - 1} y2={SURFACE_Y - 1 - lift} />
          <line x1="55" x2="65" y1={SURFACE_Y - 1} y2={SURFACE_Y - 1} />
          <line x1="55" x2="65" y1={SURFACE_Y - 1 - lift} y2={SURFACE_Y - 1 - lift} />
        </g>
        <line x1="2" x2="118" y1={SURFACE_Y + 3} y2={SURFACE_Y + 3} strokeDasharray="2 4" opacity=".5" />
      </svg>
    </div>
  )
}
