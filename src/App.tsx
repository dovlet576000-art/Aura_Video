import { useEffect, useMemo, useRef, useState } from 'react'
import { getEngine } from '@/audio/AudioEngine'
import { useTheme } from '@/hooks/useTheme'
import { useHotkeys } from '@/hooks/useHotkeys'
import { useMediaSession } from '@/hooks/useMediaSession'
import { usePlayer } from '@/hooks/usePlayer'
import { TopBar, type View } from '@/components/layout/TopBar'
import { NowPlaying } from '@/components/player/NowPlaying'
import { TrackList } from '@/components/player/TrackList'
import { NoticeBar } from '@/components/player/NoticeBar'
import { Studio } from '@/components/studio/Studio'
import { SpaceEngine } from '@/components/studio/SpaceEngine'
import { useHalls } from '@/hooks/useHalls'
import type { SpaceMode } from '@/audio/irManifest'
import type { VirtMode } from '@/audio/virtMath'
import { UserPresets } from '@/components/presets/UserPresets'
import { Equalizer } from '@/components/equalizer/Equalizer'
import { Library } from '@/components/library/Library'
import { SettingsView } from '@/components/settings/SettingsView'
import { ACCEPT } from '@/utils/mediaFiles'
import { Splash } from '@/components/ui/Splash'
import { DEFAULT_PARAMS, EQ_BANDS } from '@/audio/params'
import { PresetManager } from '@/audio/PresetManager'
import { PRESETS } from '@/audio/presets'
import { MAX_USER_PRESETS, cleanName, createPreset, parseImport, serialize, type UserPreset } from '@/utils/userPresets'
import { loadSettings, saveSettings } from '@/utils/storage'
import { cleanUserName } from '@/utils/greeting'
import type { ReverbParams, ReverbParamKey } from '@/types'

export default function App() {
  const { theme, setTheme, mode, setMode, scheme } = useTheme()
  const [view, setView] = useState<View>('now')
  const [saved] = useState(loadSettings)
  const [dsp, setDsp] = useState(saved.dsp)
  const [params, setParams] = useState<ReverbParams>(saved.params)
  const [preset, setPreset] = useState<string | null>(saved.preset)
  const [eq, setEq] = useState<number[]>(saved.eq)
  const [userPresets, setUserPresets] = useState<UserPreset[]>(saved.userPresets)
  const [loudnessMatch, setLoudnessMatch] = useState(saved.loudnessMatch)
  const [userName, setUserName] = useState(saved.userName)
  const [spaceMode, setSpaceMode] = useState<SpaceMode>(saved.spaceMode)
  const [hallId, setHallId] = useState<string | null>(saved.hallId)
  const [virtMode, setVirtMode] = useState<VirtMode>(saved.virtMode)
  const [virtAmount, setVirtAmount] = useState(saved.virtAmount)
  const [enhProcess, setEnhProcess] = useState(saved.enhProcess)
  const [enhContour, setEnhContour] = useState(saved.enhContour)
  const { halls, ready: hallsReady } = useHalls()
  // пока каталог не прочитан, зал не выбираем: сохранённая запись может оказаться в манифесте
  const hall = useMemo(() => (hallsReady ? halls.find(h => h.id === hallId) ?? halls[0] ?? null : null), [halls, hallsReady, hallId])
  const [query, setQuery] = useState('')
  const [splash, setSplash] = useState(true)
  const player = usePlayer()
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => { getEngine().setDsp(dsp) }, [dsp])
  useEffect(() => { getEngine().setReverbParams(params) }, [params])
  useEffect(() => { getEngine().setEqGains(eq) }, [eq])
  useEffect(() => { getEngine().setLoudnessMatch(loudnessMatch) }, [loudnessMatch])
  useEffect(() => { saveSettings({ userName: cleanUserName(userName) }) }, [userName])
  useEffect(() => { getEngine().setSpaceMode(spaceMode) }, [spaceMode])
  useEffect(() => { getEngine().setHall(hall) }, [hall])
  useEffect(() => { getEngine().setVirtualizer(virtMode, virtAmount / 100) }, [virtMode, virtAmount])
  useEffect(() => { saveSettings({ spaceMode, hallId, virtMode, virtAmount }) }, [spaceMode, hallId, virtMode, virtAmount])
  useEffect(() => { getEngine().setEnhancer(enhProcess / 100, enhContour / 100) }, [enhProcess, enhContour])
  useEffect(() => { saveSettings({ enhProcess, enhContour }) }, [enhProcess, enhContour])
  useEffect(() => { saveSettings({ dsp, params, eq, preset, userPresets, loudnessMatch }) }, [dsp, params, eq, preset, userPresets, loudnessMatch])

  const presets = useRef(new PresetManager())
  const paramsRef = useRef(params); paramsRef.current = params
  const eqRef = useRef(eq); eqRef.current = eq
  useEffect(() => { const m = presets.current; return () => m.cancel() }, [])

  const onParam = (k: ReverbParamKey, v: number) => { presets.current.cancel(); setParams(p => ({ ...p, [k]: v })); setPreset(null) }
  const onPreset = (n: string) => { if (presets.current.apply(n, paramsRef.current, setParams)) setPreset(n) }
  const builtinNames = useMemo(() => PRESETS.map(p => p.name), [])

  const applyUserPreset = (u: UserPreset) => { presets.current.applyTo(u.params, paramsRef.current, setParams); setEq([...u.eq]); setPreset(u.name) }
  const savePreset = (raw: string): string | null => {
    const name = cleanName(raw)
    if (!name) return 'Введите название'
    if (builtinNames.some(b => b.toLowerCase() === name.toLowerCase())) return 'Это имя занято встроенным пресетом'
    const existing = userPresets.find(x => x.name.toLowerCase() === name.toLowerCase())
    if (!existing && userPresets.length >= MAX_USER_PRESETS) return `Не больше ${MAX_USER_PRESETS} пресетов`
    const created = createPreset(name, paramsRef.current, eqRef.current)
    setUserPresets(list => (existing ? list.map(x => (x.id === existing.id ? { ...created, id: existing.id } : x)) : [...list, created]))
    setPreset(name)
    return null
  }
  const deleteUserPreset = (id: string) => {
    const removed = userPresets.find(x => x.id === id)
    setUserPresets(list => list.filter(x => x.id !== id))
    if (removed && removed.name === preset) setPreset(null)
  }
  const exportPresets = () => {
    const url = URL.createObjectURL(new Blob([serialize(userPresets)], { type: 'application/json' }))
    const a = document.createElement('a'); a.href = url; a.download = 'aura-video-presets.json'; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const importPresets = async (file: File): Promise<string> => {
    const res = parseImport(await file.text(), [...builtinNames, ...userPresets.map(x => x.name)])
    if (!res) return 'Файл не похож на пресеты Aura Video'
    const room = Math.max(MAX_USER_PRESETS - userPresets.length, 0)
    const take = res.presets.slice(0, room)
    setUserPresets(list => [...list, ...take])
    const skipped = res.skipped + (res.presets.length - take.length)
    return `Добавлено пресетов: ${take.length}${skipped ? `, пропущено: ${skipped}` : ''}`
  }

  const resetAudio = () => { presets.current.cancel(); setParams(DEFAULT_PARAMS); setPreset(null); setEq(EQ_BANDS.map(() => 0)); setDsp(true) }

  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => (q ? player.tracks.filter(t => `${t.title} ${t.artist}`.toLowerCase().includes(q)) : player.tracks), [player.tracks, q])
  const current = player.tracks.find(t => t.id === player.currentId)
  const removeTrack = (id: string) => player.remove(id)
  useEffect(() => { getEngine().resetLufs() }, [player.currentId]) // интегральная громкость считается по текущему треку
  const openPicker = () => fileInput.current?.click()

  useHotkeys({
    togglePlay: player.togglePlay,
    seekBy: dt => player.seek(Math.max(0, player.position + dt)),
    volumeBy: d => player.setVolume(Math.min(100, Math.max(0, player.volume + d))),
    next: player.next,
    prev: player.prev,
    toggleDsp: () => setDsp(v => !v),
    toggleShuffle: player.toggleShuffle,
    cycleRepeat: player.cycleRepeat
  })
  useMediaSession(player, current)

  return (
    <div className="min-h-[100dvh] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-[100dvh] w-full flex-col gap-4 p-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-4">
        <TopBar view={view} onView={setView} userName={userName} query={query} onQuery={setQuery} dsp={dsp} onDsp={setDsp} onAdd={openPicker}
          tracks={player.tracks} currentId={player.currentId} playing={player.playing} onPlay={player.playNow} />
        <NoticeBar player={player} current={current} />
          <main key={view} className="min-w-0 flex-1 animate-view-in">
            {view === 'now' && (
              <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,26%)]">
                <div className="min-w-0 space-y-4">
                  <NowPlaying player={player} onAdd={openPicker} />
                  <Equalizer gains={eq} activeSpatialPreset={preset} dsp={dsp}
                    onGain={(i, v) => setEq(g => g.map((x, j) => (j === i ? v : x)))} onSetAllGains={setEq} onReset={() => setEq(EQ_BANDS.map(() => 0))}
                    onPause={() => { if (player.playing) player.togglePlay() }} />
                </div>
                <aside className="panel min-w-0 p-4 xl:sticky xl:top-4 xl:flex xl:h-[calc(100dvh-8.5rem)] xl:flex-col" aria-label="Очередь воспроизведения">
                  <h3 className="section-label mb-3 truncate">Очередь воспроизведения{q && ` · найдено ${filtered.length}`}</h3>
                  <TrackList tracks={filtered} currentId={player.currentId} playing={player.playing} onSelect={player.select} onRemove={removeTrack}
                    emptyText={player.tracks.length === 0 ? 'Добавьте видео кнопкой «+» вверху' : 'Ничего не найдено'} className="max-h-[420px] xl:max-h-none xl:min-h-0 xl:flex-1" />
                </aside>
              </div>
            )}
            {view === 'studio' && (
              <div className="space-y-5">
                <Studio params={params} preset={preset} onParam={onParam} onPreset={onPreset} />
                <SpaceEngine mode={spaceMode} onMode={setSpaceMode} halls={halls} hallId={hall?.id ?? null} onHall={setHallId}
                  virtMode={virtMode} onVirtMode={setVirtMode} virtAmount={virtAmount} onVirtAmount={setVirtAmount}
                  enhProcess={enhProcess} onEnhProcess={setEnhProcess} enhContour={enhContour} onEnhContour={setEnhContour} />
                <UserPresets presets={userPresets} activeName={preset} onApply={applyUserPreset} onSave={savePreset} onDelete={deleteUserPreset} onExport={exportPresets} onImport={importPresets} />
              </div>
            )}
            {view === 'library' && (
              <Library tracks={filtered} total={player.tracks.length} currentId={player.currentId} playing={player.playing}
                onSelect={player.select} onRemove={removeTrack} onAdd={openPicker} query={q} />
            )}
            {view === 'settings' && (
              <SettingsView theme={theme} onTheme={setTheme} mode={mode} onMode={setMode} scheme={scheme} loudnessMatch={loudnessMatch} onLoudnessMatch={setLoudnessMatch} userName={userName} onUserName={setUserName}
                trackCount={player.tracks.length} onClearLibrary={player.clearLibrary} onReset={resetAudio} />
            )}
          </main>
      </div>
      {splash && <Splash onDone={() => setSplash(false)} />}
      <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden
        onChange={e => { void player.addFiles(e.target.files); e.target.value = '' }} />
    </div>
  )
}
