import { PollingRate } from './ipc'

const CAPACITY_MAH = 300
const USABLE = 0.9

// ASSUMED average draw in mA while in use. The mouse does not report its
// current, so these are not measurements: they are picked so a 300 mAh cell
// lands near what comparable 8K mice advertise (about 180-200 h at 1K and
// 25-30 h at 8K). Replace them once real discharge times are known.
const DRAW_MA: Record<PollingRate, number> = {
  Hz125: 1.2,
  Hz250: 1.25,
  Hz500: 1.3,
  Hz1000: 1.5,
  Hz2000: 3,
  Hz4000: 5.5,
  Hz8000: 10,
}
const FPS20K_MA = 1.5
const FULL_POWER_MA = 1
const LOW_POWER_FACTOR = 0.85
const TOLERANCE = 0.25

export interface PowerSettings {
  pollingRate: PollingRate
  workMode: number
  fps20k: boolean
  fullPower: boolean
}

/** Estimated usage time in hours as [low, high] for a given charge. */
export function estimateHours(s: PowerSettings, percent = 100): [number, number] {
  let draw = DRAW_MA[s.pollingRate]
  if (s.workMode === 0) draw *= LOW_POWER_FACTOR
  if (s.fps20k) draw += FPS20K_MA
  if (s.fullPower) draw += FULL_POWER_MA
  const hours = (CAPACITY_MAH * USABLE * (percent / 100)) / draw
  // Coarse steps: the estimate does not justify single-hour precision.
  const round = (h: number) => (h >= 20 ? Math.round(h / 5) * 5 : Math.round(h))
  return [round(hours * (1 - TOLERANCE)), round(hours * (1 + TOLERANCE))]
}
