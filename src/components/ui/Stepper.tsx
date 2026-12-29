import { ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

interface Props {
  children: ReactNode
  onIncrease: () => void
  onDecrease: () => void
  canIncrease: boolean
  canDecrease: boolean
  increaseLabel: string
  decreaseLabel: string
  disabled?: boolean
}

const BUTTON = 'flex h-[18px] w-7 items-center justify-center transition enabled:hover:bg-white/10 disabled:opacity-30'

export default function Stepper({ children, onIncrease, onDecrease, canIncrease, canDecrease, increaseLabel, decreaseLabel, disabled = false }: Props) {
  return (
    <div className={`flex shrink-0 items-stretch overflow-hidden rounded-lg border border-white/15 bg-white/[.04] ${disabled ? 'opacity-40' : ''}`}>
      <span className="w-[4.5rem] self-center text-center text-sm font-semibold tabular-nums">{children}</span>
      <div className="flex flex-col border-l border-white/15">
        <button onClick={onIncrease} disabled={disabled || !canIncrease} aria-label={increaseLabel} className={BUTTON}>
          <ChevronUp size={12} />
        </button>
        <button onClick={onDecrease} disabled={disabled || !canDecrease} aria-label={decreaseLabel} className={`${BUTTON} border-t border-white/15`}>
          <ChevronDown size={12} />
        </button>
      </div>
    </div>
  )
}
