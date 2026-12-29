/** Travel (px) and direction changes needed for a trustworthy measurement. */
const NEEDED_TRAVEL = 5000
const NEEDED_TURNS = 4
/** Movement is summed into pieces this long, so 1 px rounding cancels out. */
const CHUNK = 40
/** Smaller errors are within normal hand movement. */
export const MIN_ERROR = 2
const MAX_ERROR = 35

/** Measures how far left/right swipes deviate from horizontal. */
export class SwipeMeasurement {
  private x = 0
  private y = 0
  private sxx = 0
  private sxy = 0
  private syy = 0
  private travel = 0
  private turns = 0
  private direction = 0

  add(dx: number, dy: number) {
    this.x += dx
    this.y += dy
    const length = Math.hypot(this.x, this.y)
    if (length < CHUNK) return
    this.sxx += this.x * this.x
    this.sxy += this.x * this.y
    this.syy += this.y * this.y
    this.travel += length
    const direction = Math.sign(this.x)
    if (this.direction && direction && direction !== this.direction) this.turns++
    if (direction) this.direction = direction
    this.x = this.y = 0
  }

  /** 0..1 */
  get progress() {
    return Math.min(1, this.travel / NEEDED_TRAVEL, (this.turns + 1) / (NEEDED_TURNS + 1))
  }

  get done() {
    return this.travel >= NEEDED_TRAVEL && this.turns >= NEEDED_TURNS
  }

  /** Degrees, positive = moving right drifts down. Null if not a horizontal swipe. */
  get error(): number | null {
    const deg = (Math.atan2(2 * this.sxy, this.sxx - this.syy) / 2) * (180 / Math.PI)
    return Math.abs(deg) <= MAX_ERROR ? deg : null
  }
}

/** Which way the device turns the cursor for positive values (+1 or -1). */
export type AngleSign = 1 | -1

export const correctedAngle = (current: number, error: number, sign: AngleSign) =>
  Math.max(-45, Math.min(45, Math.round(current - sign * error)))

/**
 * Judges the check run after applying a correction. A wrong sign doubles the
 * error instead of removing it, which tells both cases apart.
 */
export function judgeCheck(first: number, second: number): 'ok' | 'flipped' | 'unclear' {
  const tolerance = Math.max(MIN_ERROR, Math.abs(first) / 2)
  if (Math.abs(second) <= tolerance) return 'ok'
  if (Math.abs(second - 2 * first) <= tolerance) return 'flipped'
  return 'unclear'
}

const SIGN_KEY = 'sensor-angle-sign'

export function loadSign(): AngleSign | null {
  const v = localStorage.getItem(SIGN_KEY)
  return v === '1' ? 1 : v === '-1' ? -1 : null
}

export function saveSign(sign: AngleSign) {
  try { localStorage.setItem(SIGN_KEY, String(sign)) } catch { /* best effort */ }
}
