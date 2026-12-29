import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, FolderOpen, Gamepad2, Layers, Pencil, Plus, RefreshCw, Save, Search, Trash2 } from 'lucide-react'
import Card from '../ui/Card'
import Switch from '../ui/Switch'
import ConfirmDialog from '../ConfirmDialog'
import { ConfigInfo, ConfigOverview, Game, configApi, createDemoConfigApi } from '../../lib/configs'
import type { DeviceSettings } from '../../lib/ipc'
import { matchProfile } from '../../lib/sensorProfiles'
import { notifyError, notifyOk } from '../../lib/toast'

interface Props {
  active: boolean
  connected: boolean
  demoMode: boolean
  demoSettings: DeviceSettings
  /** Changes whenever the mouse got new settings from elsewhere. */
  revision: number
  /** The mouse has new settings; the other tabs need to reload. */
  onApplied: () => void
}

type Pending = { kind: 'overwrite' | 'delete'; config: ConfigInfo }

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export default function ConfigsTab({ active, connected, demoMode, demoSettings, revision, onApplied }: Props) {
  const { t } = useTranslation()
  const api = useMemo(() => (demoMode ? createDemoConfigApi(demoSettings) : configApi), [demoMode, demoSettings])
  const [data, setData] = useState<ConfigOverview | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [games, setGames] = useState<Game[] | null>(null)
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)

  const refreshCurrent = useCallback(() => {
    // Fails while the mouse rests; then simply nothing is marked as active.
    return api.current().then(setCurrent, () => setCurrent(null))
  }, [api])

  const loadGames = useCallback(() => {
    return api.games().then(setGames, e => { setGames([]); notifyError(String(e)) })
  }, [api])

  useEffect(() => {
    if (!active) return
    api.overview().then(setData, e => notifyError(String(e)))
    if (connected) void refreshCurrent()
    else setCurrent(null)
  }, [active, api, connected, refreshCurrent, revision])

  useEffect(() => {
    if (active) void loadGames()
  }, [active, loadGames])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try { await action() } catch (e) { notifyError(t('configs.failed', { error: String(e) })) } finally { setBusy(false) }
  }

  const saveNew = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void run(async () => {
      setData(await api.save(null, name))
      notifyOk(t('configs.saved', { name: name.trim() }))
      setName('')
      await refreshCurrent()
    })
  }

  const apply = (config: ConfigInfo) => run(async () => {
    try {
      await api.apply(config.id)
      setCurrent(config.id)
      notifyOk(t('configs.applied', { name: config.name }))
    } finally {
      // Also after a failure: some settings may have gone through.
      onApplied()
    }
  })

  const confirmPending = () => {
    if (!pending) return
    const { kind, config } = pending
    setPending(null)
    void run(async () => {
      setData(kind === 'delete' ? await api.remove(config.id) : await api.save(config.id, config.name))
      if (kind === 'overwrite') notifyOk(t('configs.saved', { name: config.name }))
      await refreshCurrent()
    })
  }

  const finishRename = () => {
    if (!editing) return
    const { id, name: next } = editing
    setEditing(null)
    const old = data?.profiles.find(p => p.id === id)?.name
    if (next.trim() && next.trim() !== old) void run(async () => setData(await api.rename(id, next)))
  }

  const setRule = (game: Pick<Game, 'name' | 'path'>, profileId: string | null) =>
    run(async () => setData(await api.setRule(game, profileId)))

  const pickGame = () => run(async () => {
    const picked = await api.pickGame()
    if (!picked) return
    setGames(list => (list?.some(g => samePath(g.path, picked.path)) ? list : [picked, ...(list ?? [])]))
    setQuery(picked.name)
    // Without a rule the game would be forgotten, so start with the first config.
    const known = data?.rules.some(r => samePath(r.path, picked.path))
    if (!known && data?.profiles.length) setData(await api.setRule(picked, data.profiles[0].id))
  })

  const summary = ({ settings: s }: ConfigInfo) => {
    const sensor = matchProfile(s.work_mode, s.fps20k, s.full_power === 1)
    return [
      `${s.dpi_values[s.active_dpi_stage]} DPI`,
      `${s.polling_rate.slice(2)} Hz`,
      sensor && t(`performance.profile.${sensor}`),
    ].filter(Boolean).join(' · ')
  }

  const configs = data?.profiles ?? []
  const ruleFor = (game: Game) => data?.rules.find(r => samePath(r.path, game.path))
  // Assigned games stay listed even if they are no longer found.
  const allGames: Game[] = [
    ...(data?.rules ?? [])
      .filter(r => !games?.some(g => samePath(g.path, r.path)))
      .map(r => ({ name: r.name, path: r.path, running: false })),
    ...(games ?? []),
  ]
  const rank = (g: Game) => (ruleFor(g) ? 0 : g.running ? 1 : 2)
  const shownGames = allGames
    .filter(g => g.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))

  const iconButton = 'rounded-lg p-2 text-white/55 transition enabled:hover:bg-white/10 enabled:hover:text-white disabled:opacity-35'
  const field = 'rounded-lg border border-white/10 bg-white/[.06] px-3 py-2 text-sm outline-none transition focus:border-accent/70'

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs uppercase tracking-[.32em] text-accent/80">{t('configs.eyebrow')}</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight">{t('configs.title')}</h2>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold"><Layers size={16} />{t('configs.listTitle')}</p>
            <p className="mt-1.5 text-xs text-white/55">{t('configs.listDesc')}</p>
          </div>
          <form onSubmit={saveNew} className="flex gap-2">
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              maxLength={40}
              placeholder={t('configs.namePlaceholder')}
              aria-label={t('configs.namePlaceholder')}
              className={`${field} w-44`}
            />
            <button
              type="submit"
              disabled={!connected || busy || !name.trim()}
              className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-black transition enabled:hover:brightness-110 disabled:opacity-40"
            >
              <Plus size={15} />{t('configs.save')}
            </button>
          </form>
        </div>

        {data && configs.length === 0 && (
          <p className="mt-5 rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-white/55">{t('configs.empty')}</p>
        )}
        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
          {configs.map(config => {
            const isActive = current === config.id
            return (
              <div key={config.id} className={`rounded-xl border p-4 ${isActive ? 'border-accent/70 bg-accent/[.07]' : 'border-white/10 bg-white/[.03]'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {editing?.id === config.id ? (
                      <input
                        autoFocus
                        value={editing.name}
                        maxLength={40}
                        aria-label={t('configs.rename')}
                        onChange={e => setEditing({ id: config.id, name: e.target.value })}
                        onBlur={finishRename}
                        onKeyDown={e => {
                          if (e.key === 'Enter') finishRename()
                          if (e.key === 'Escape') setEditing(null)
                        }}
                        className={`${field} w-full py-1`}
                      />
                    ) : (
                      <p className="truncate font-semibold" title={config.name}>{config.name}</p>
                    )}
                    <p className="mt-1 text-xs text-white/55">{summary(config)}</p>
                  </div>
                  <div className="flex shrink-0">
                    <button className={iconButton} disabled={busy} title={t('configs.rename')} aria-label={t('configs.rename')} onClick={() => setEditing({ id: config.id, name: config.name })}><Pencil size={15} /></button>
                    <button className={iconButton} disabled={busy || !connected || isActive} title={t('configs.overwrite')} aria-label={t('configs.overwrite')} onClick={() => setPending({ kind: 'overwrite', config })}><Save size={15} /></button>
                    <button className={iconButton} disabled={busy} title={t('configs.delete')} aria-label={t('configs.delete')} onClick={() => setPending({ kind: 'delete', config })}><Trash2 size={15} /></button>
                  </div>
                </div>
                <button
                  onClick={() => apply(config)}
                  disabled={!connected || busy || isActive}
                  className={`mt-3 flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition ${
                    isActive ? 'text-accent' : 'bg-white/[.08] enabled:hover:bg-white/[.14] disabled:opacity-40'
                  }`}
                >
                  {isActive ? <><Check size={15} />{t('configs.active')}</> : t('configs.apply')}
                </button>
              </div>
            )
          })}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-6">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold"><Gamepad2 size={16} />{t('configs.autoTitle')}</p>
            <p className="mt-1.5 text-xs text-white/55">{t('configs.autoDesc')}</p>
            {data?.active_game && <p className="mt-1.5 text-xs text-accent">{t('configs.activeGame', { game: data.active_game })}</p>}
          </div>
          <Switch
            checked={data?.auto_switch ?? false}
            onChange={enabled => run(async () => setData(await api.setAutoSwitch(enabled)))}
            disabled={!data || busy}
          />
        </div>

        <div className="mb-3 mt-5 flex flex-wrap gap-2">
          <label className={`${field} flex min-w-[12rem] flex-1 items-center gap-2 focus-within:border-accent/70`}>
            <Search size={15} className="text-white/45" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('configs.search')} aria-label={t('configs.search')} className="w-full bg-transparent outline-none" />
          </label>
          <button onClick={() => loadGames()} title={t('configs.rescan')} aria-label={t('configs.rescan')} className={`${iconButton} border border-white/10`}><RefreshCw size={16} /></button>
          <button
            onClick={pickGame}
            disabled={busy || demoMode || configs.length === 0}
            className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[.06] px-4 py-2 text-sm font-semibold transition enabled:hover:bg-white/[.12] disabled:opacity-40"
          >
            <FolderOpen size={15} />{t('configs.pickExe')}
          </button>
        </div>
        {data && configs.length === 0 && <p className="mb-3 text-xs text-amber-400/90">{t('configs.needConfig')}</p>}

        <div className="max-h-[26rem] divide-y divide-white/[.07] overflow-y-auto rounded-xl border border-white/10">
          {games === null && <p className="p-4 text-sm text-white/55">{t('configs.scanning')}</p>}
          {games !== null && shownGames.length === 0 && <p className="p-4 text-sm text-white/55">{t('configs.noGames')}</p>}
          {shownGames.map(game => {
            const rule = ruleFor(game)
            return (
              <div key={game.path} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <span className="truncate">{game.name}</span>
                    {game.running && <span className="shrink-0 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">{t('configs.running')}</span>}
                  </p>
                  <p className="truncate text-xs text-white/40" title={game.path}>{game.path}</p>
                </div>
                <select
                  value={rule?.profile_id ?? ''}
                  onChange={e => setRule(game, e.target.value || null)}
                  disabled={busy || configs.length === 0}
                  aria-label={t('configs.assign', { game: game.name })}
                  className={`${field} w-44 shrink-0 disabled:opacity-40 ${rule ? 'border-accent/60 font-semibold' : 'text-white/60'}`}
                >
                  <option value="" className="bg-zinc-950 text-white">{t('configs.none')}</option>
                  {configs.map(c => <option key={c.id} value={c.id} className="bg-zinc-950 text-white">{c.name}</option>)}
                </select>
              </div>
            )
          })}
        </div>
      </Card>

      {pending && (
        <ConfirmDialog
          title={t(pending.kind === 'delete' ? 'configs.delete' : 'configs.overwrite')}
          message={t(pending.kind === 'delete' ? 'configs.deleteConfirm' : 'configs.overwriteConfirm', { name: pending.config.name })}
          confirmLabel={t(pending.kind === 'delete' ? 'configs.delete' : 'configs.overwrite')}
          cancelLabel={t('other.cancel')}
          onConfirm={confirmPending}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  )
}
