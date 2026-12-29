import { invoke } from '@tauri-apps/api/tauri'
import type { DeviceSettings } from './ipc'

export interface ConfigInfo {
  id: string
  name: string
  settings: DeviceSettings
}

export interface GameRule {
  name: string
  path: string
  profile_id: string
}

export interface ConfigOverview {
  profiles: ConfigInfo[]
  rules: GameRule[]
  auto_switch: boolean
  active_game: string | null
}

export interface Game {
  name: string
  path: string
  running: boolean
}

export interface ConfigSwitched {
  profile: string | null
  game: string | null
}

export interface ConfigApi {
  overview: () => Promise<ConfigOverview>
  /** Id of the config that matches the mouse right now. */
  current: () => Promise<string | null>
  /** Saves the mouse's settings as a new config, or into config `id`. */
  save: (id: string | null, name: string) => Promise<ConfigOverview>
  rename: (id: string, name: string) => Promise<ConfigOverview>
  remove: (id: string) => Promise<ConfigOverview>
  apply: (id: string) => Promise<void>
  setRule: (game: Pick<Game, 'name' | 'path'>, profileId: string | null) => Promise<ConfigOverview>
  setAutoSwitch: (enabled: boolean) => Promise<ConfigOverview>
  games: () => Promise<Game[]>
  pickGame: () => Promise<Game | null>
}

export const configApi: ConfigApi = {
  overview: () => invoke('cmd_profiles'),
  current: () => invoke('cmd_profile_current'),
  save: (id, name) => invoke('cmd_profile_save', { id, name }),
  rename: (id, name) => invoke('cmd_profile_rename', { id, name }),
  remove: id => invoke('cmd_profile_delete', { id }),
  apply: id => invoke('cmd_profile_apply', { id }),
  setRule: ({ name, path }, profileId) => invoke('cmd_set_game_rule', { name, path, profileId }),
  setAutoSwitch: enabled => invoke('cmd_set_auto_switch', { enabled }),
  games: () => invoke('cmd_list_games'),
  pickGame: () => invoke('cmd_pick_game'),
}

/** Same behaviour in memory only, for demo mode. */
export function createDemoConfigApi(settings: DeviceSettings): ConfigApi {
  const counterStrike = { name: 'Counter-Strike 2', path: 'C:\\Demo\\Counter-Strike 2' }
  let nextId = 3
  let active: string | null = '1'
  let data: ConfigOverview = {
    profiles: [
      { id: '1', name: 'Standard', settings },
      { id: '2', name: 'FPS', settings: { ...settings, polling_rate: 'Hz4000', fps20k: true, active_dpi_stage: 0 } },
    ],
    rules: [{ ...counterStrike, profile_id: '2' }],
    auto_switch: true,
    active_game: null,
  }
  const change = async (next: Partial<ConfigOverview>) => (data = { ...data, ...next })

  return {
    overview: async () => data,
    current: async () => active,
    save: async (id, name) => {
      active = id ?? String(nextId++)
      return change({
        profiles: id
          ? data.profiles.map(p => (p.id === id ? { ...p, settings } : p))
          : [...data.profiles, { id: active, name, settings }],
      })
    },
    rename: (id, name) => change({ profiles: data.profiles.map(p => (p.id === id ? { ...p, name } : p)) }),
    remove: id => change({
      profiles: data.profiles.filter(p => p.id !== id),
      rules: data.rules.filter(r => r.profile_id !== id),
    }),
    apply: async id => { active = id },
    setRule: ({ name, path }, profileId) => change({
      rules: [...data.rules.filter(r => r.path !== path), ...(profileId ? [{ name, path, profile_id: profileId }] : [])],
    }),
    setAutoSwitch: enabled => change({ auto_switch: enabled }),
    games: async () => [
      { ...counterStrike, running: false },
      { name: 'Deadlock', path: 'C:\\Demo\\Deadlock', running: true },
      { name: 'Rocket League', path: 'C:\\Demo\\Rocket League', running: false },
    ],
    pickGame: async () => null,
  }
}
