export type SensorProfileId = 'eco' | 'standard' | 'competitive' | 'endgame'

export interface SensorProfile {
  id: SensorProfileId
  /** Work mode up to 1000 Hz. Above that the mouse always needs mode 2 (ultra). */
  workMode: 0 | 1
  fps20k: boolean
  fullPower: boolean
}

// The mouse stores work mode, 20K FPS and full power separately and accepts
// contradictory combinations. Profiles only expose the ones that make sense.
export const SENSOR_PROFILES: SensorProfile[] = [
  { id: 'eco', workMode: 0, fps20k: false, fullPower: false },
  { id: 'standard', workMode: 1, fps20k: false, fullPower: false },
  { id: 'competitive', workMode: 1, fps20k: true, fullPower: false },
  { id: 'endgame', workMode: 1, fps20k: true, fullPower: true },
]

/** The profile matching the mouse's current state, or null for a custom mix. */
export function matchProfile(workMode: number, fps20k: boolean, fullPower: boolean): SensorProfileId | null {
  const base = workMode === 0 ? 0 : 1
  return SENSOR_PROFILES.find(p => p.workMode === base && p.fps20k === fps20k && p.fullPower === fullPower)?.id ?? null
}
