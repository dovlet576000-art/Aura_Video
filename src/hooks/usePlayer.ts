import { useCallback, useEffect, useRef, useState } from 'react'
import type { Track } from '@/types'
import { getEngine } from '@/audio/AudioEngine'
import { probeVideo } from '@/utils/videoProbe'
import { convertForPlayback, isAbort } from '@/utils/transcode'
import { isSubtitle, isVideoFile, matchSubtitles } from '@/utils/mediaFiles'
import { loadSettings, saveSettings, type RepeatMode } from '@/utils/storage'
import { pickNext } from '@/utils/playOrder'
import { newId } from '@/utils/id'
import { orderForPlayback } from '@/utils/collections'
import { MAX_RATE, MIN_RATE } from '@/audio/AudioEngine'
import type { SleepMode } from '@/utils/sleep'

export type { RepeatMode }
export const MAX_TRACKS = 200
const UNSUPPORTED_VIDEO = 'Видео не поддерживается браузером (формат или кодек). Его можно преобразовать в MP4 (H.264 + AAC) кнопкой «Преобразовать»'

/** Очередь воспроизведения из избранного или плейлиста: следующий/предыдущий трек выбираются только из неё. */
export interface PlayQueue { ids: string[]; label: string }

export type PlayerApi = ReturnType<typeof usePlayer>

export function usePlayer() {
  const engine = getEngine()
  const [saved] = useState(loadSettings)
  const [tracks, setTracks] = useState<Track[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [volume, setVolumeState] = useState(saved.volume)
  const [shuffle, setShuffle] = useState(saved.shuffle)
  const [repeat, setRepeat] = useState<RepeatMode>(saved.repeat)
  const [notice, setNotice] = useState<string | null>(null)
  const [converting, setConverting] = useState<{ id: string; progress: number; stage: string } | null>(null)
  const convertCtl = useRef<AbortController | null>(null)
  const [seekCount, setSeekCount] = useState(0)
  const [speed, setSpeedState] = useState(1)
  const [sleep, setSleepState] = useState<{ mode: SleepMode; remaining: number }>({ mode: 'off', remaining: 0 })
  const [queue, setQueueState] = useState<PlayQueue | null>(null)

  const tracksRef = useRef(tracks); tracksRef.current = tracks
  const currentRef = useRef(currentId); currentRef.current = currentId
  const playingRef = useRef(playing); playingRef.current = playing
  const shuffleRef = useRef(shuffle); shuffleRef.current = shuffle
  const repeatRef = useRef(repeat); repeatRef.current = repeat
  const queueRef = useRef<PlayQueue | null>(null)
  const playedRef = useRef(new Set<string>())
  const historyRef = useRef<string[]>([])
  const shuffleCache = useRef<{ from: string | null; to: string } | null>(null)

  const patch = useCallback((id: string, p: Partial<Track>) => setTracks(t => t.map(x => (x.id === id ? { ...x, ...p } : x))), [])
  const setPlayingBoth = (v: boolean) => { playingRef.current = v; setPlaying(v) }
  const setQueue = (q: PlayQueue | null) => { queueRef.current = q; setQueueState(q) }
  /** Готовые треки в порядке воспроизведения: вся библиотека или активная очередь (избранное / плейлист). */
  const readyIds = () => {
    return orderForPlayback(tracksRef.current.filter(t => t.status === 'ready').map(t => t.id), queueRef.current?.ids ?? null)
  }

  useEffect(() => { engine.setVolume(volume / 100) }, [engine, volume])
  useEffect(() => { saveSettings({ volume, shuffle, repeat }) }, [volume, shuffle, repeat])
  useEffect(() => { engine.setRate(speed) }, [engine, speed])

  /** Какой трек играть следом (auto — трек закончился сам). В shuffle выбор запоминается, чтобы его можно было заранее декодировать. */
  const peekNext = useCallback((auto: boolean): string | null => {
    const ids = readyIds()
    const cur = currentRef.current
    if (auto && repeatRef.current === 'one') return cur
    const c = shuffleCache.current
    if (shuffleRef.current && c && c.from === cur && ids.includes(c.to)) return c.to
    const to = pickNext({ ids, current: cur, shuffle: shuffleRef.current, repeat: repeatRef.current, played: playedRef.current, random: Math.random }, auto)
    if (auto && shuffleRef.current && to && to !== cur) shuffleCache.current = { from: cur, to }
    return to
  }, [])

  const start = useCallback((id: string, from?: number) => {
    setPlayingBoth(true)
    const ids = readyIds()
    if (ids.length > 0 && ids.every(x => playedRef.current.has(x))) playedRef.current.clear() // новый круг
    playedRef.current.add(id)
    engine.play(id, from).then(() => {
      if (currentRef.current !== id) return
      const known = tracksRef.current.find(t => t.id === id)
      const d = engine.getDuration()
      if (known && known.duration === null && d > 0) patch(id, { duration: d })
    }).catch((e: unknown) => {
      setNotice(e instanceof Error ? e.message : 'Не удалось начать воспроизведение')
      if (currentRef.current === id) setPlayingBoth(false)
    })
  }, [engine, patch])

  const goTo = useCallback((id: string, autoplay: boolean, fromHistory = false) => {
    const prev = currentRef.current
    if (!fromHistory && prev && prev !== id) historyRef.current = [...historyRef.current.slice(-49), prev]
    shuffleCache.current = null
    setCurrentId(id); currentRef.current = id; setPosition(0)
    if (autoplay) start(id, 0)
    else { engine.cue(id); setPlayingBoth(false) }
  }, [engine, start])

  useEffect(() => {
    engine.onEnded = () => {
      const to = peekNext(true)
      if (to) goTo(to, true)
      else { setPlayingBoth(false); setPosition(0) }
    }
    engine.onError = msg => setNotice(msg)
    // видео остановлено или запущено снаружи (окно «картинка в картинке», медиаклавиши) / не открылось
    engine.onMediaState = on => { setPlayingBoth(on); setPosition(engine.getPosition()) }
    engine.onTrackError = (id, msg, fixable) => { patch(id, { status: 'error', error: msg, convertible: !!fixable }); setNotice(msg); if (currentRef.current === id) setPlayingBoth(false) }
    engine.onSilentAudio = id => patch(id, { convertible: true })
    engine.onSleepStop = () => { setPlayingBoth(false); setPosition(engine.getPosition()); setSleepState({ mode: 'off', remaining: 0 }) }
    return () => { engine.onMediaState = null; engine.onTrackError = null; engine.onSilentAudio = null; engine.onEnded = null; engine.onError = null; engine.onSleepStop = null }
  }, [engine, goTo, patch, peekNext])

  useEffect(() => {
    if (!playing) return
    const t = window.setInterval(() => setPosition(engine.getPosition()), 100)
    return () => window.clearInterval(t)
  }, [playing, engine])

  // освобождаем URL обложек при закрытии страницы
  useEffect(() => () => { tracksRef.current.forEach(t => { if (t.cover) URL.revokeObjectURL(t.cover) }) }, [])

  const addFiles = useCallback(async (list: FileList | null) => {
    if (!list || list.length === 0) return
    engine.init() // создаём AudioContext в ответ на действие пользователя
    const all = Array.from(list)
    const subFiles = all.filter(isSubtitle)
    const media = all.filter(isVideoFile)
    const keyOf = (f: File) => `${f.name}|${f.size}|${f.lastModified}`
    const known = new Set(tracksRef.current.map(t => t.key))
    const fresh = media.filter(f => { const k = keyOf(f); if (known.has(k)) return false; known.add(k); return true })
    const room = Math.max(MAX_TRACKS - tracksRef.current.length, 0)
    const picked = fresh.slice(0, room)
    const skipped: string[] = []
    if (media.length + subFiles.length < all.length) skipped.push('не видео')
    if (fresh.length < media.length) skipped.push('уже в библиотеке')
    if (picked.length < fresh.length) skipped.push(`лимит ${MAX_TRACKS} треков`)
    setNotice(skipped.length ? `Часть файлов пропущена: ${skipped.join(', ')}.` : null)
    if (picked.length === 0) return

    const subsFor = matchSubtitles(picked, subFiles)
    const now = Date.now()
    const added = picked.map<Track>((file, i) => ({ id: newId(), key: keyOf(file), file, addedAt: now + i, title: file.name.replace(/\.[^.]+$/, ''), artist: 'Видео', duration: null, status: 'decoding', subtitle: subsFor.get(file) }))
    tracksRef.current = [...tracksRef.current, ...added]
    setTracks(tracksRef.current)
    if (!currentRef.current) { setCurrentId(added[0].id); currentRef.current = added[0].id }

    const process = async (tr: Track) => {
      engine.register(tr.id, tr.file)
      let info
      try { info = await probeVideo(tr.file) } catch { if (tracksRef.current.some(x => x.id === tr.id)) patch(tr.id, { status: 'error', error: UNSUPPORTED_VIDEO, convertible: true }); return }
      if (!tracksRef.current.some(x => x.id === tr.id)) return // удалено, пока читали
      if (info.duration) engine.setDuration(tr.id, info.duration)
      patch(tr.id, { duration: info.duration, width: info.width, height: info.height, cover: info.poster ? URL.createObjectURL(info.poster) : undefined, status: 'ready' })
    }
    const queue = [...added]
    const worker = async () => { for (let t = queue.shift(); t; t = queue.shift()) { try { await process(t) } catch { patch(t.id, { status: 'error', error: UNSUPPORTED_VIDEO, convertible: true }) } } }
    await Promise.all([worker(), worker(), worker()])
  }, [engine, patch])

  /** Преобразует видео в MP4 (H.264 + AAC) и подменяет им исходный файл. Одно преобразование за раз. */
  const convert = useCallback(async (id: string) => {
    const t = tracksRef.current.find(x => x.id === id)
    if (!t || convertCtl.current) return
    const ctl = new AbortController()
    convertCtl.current = ctl
    setNotice(null)
    setConverting({ id, progress: 0, stage: 'Подготовка…' })
    try {
      const out = await convertForPlayback(t.file, { signal: ctl.signal, onProgress: (progress, stage) => setConverting({ id, progress, stage }) })
      if (!tracksRef.current.some(x => x.id === id)) return // удалено, пока шло преобразование
      const info = await probeVideo(out)
      if (!tracksRef.current.some(x => x.id === id)) return
      engine.replaceFile(id, out, info.duration)
      patch(id, { file: out, duration: info.duration, width: info.width, height: info.height, cover: info.poster ? URL.createObjectURL(info.poster) : t.cover, status: 'ready', error: undefined, convertible: false, converted: true })
      if (currentRef.current === id) { engine.cue(id); setPlayingBoth(false); setPosition(0) }
      setNotice(`Готово: «${t.title}» преобразовано в MP4. Можно смотреть.`)
    } catch (e) {
      setNotice(isAbort(e) ? 'Преобразование отменено.' : e instanceof Error ? e.message : 'Не удалось преобразовать видео.')
    } finally {
      convertCtl.current = null
      setConverting(null)
    }
  }, [engine, patch])
  const cancelConvert = useCallback(() => convertCtl.current?.abort(), [])

  /** Выбор трека из всей библиотеки: активная очередь сбрасывается. */
  const select = useCallback((id: string) => {
    const t = tracksRef.current.find(x => x.id === id)
    if (!t || t.status !== 'ready') return
    if (queueRef.current) { setQueue(null); playedRef.current = new Set(currentRef.current ? [currentRef.current] : []); shuffleCache.current = null }
    if (id === currentRef.current) return
    goTo(id, playingRef.current)
  }, [goTo])

  /** Выбор трека из поиска: сразу запускает воспроизведение, даже если плеер стоял на паузе. */
  const playNow = useCallback((id: string) => {
    const t = tracksRef.current.find(x => x.id === id)
    if (!t || t.status !== 'ready') return
    if (queueRef.current) { setQueue(null); playedRef.current = new Set(currentRef.current ? [currentRef.current] : []); shuffleCache.current = null }
    engine.init()
    if (id === currentRef.current) { if (!playingRef.current) start(id, engine.getPosition() || 0) }
    else goTo(id, true)
  }, [engine, goTo, start])

  /** Играть набор треков (избранное, плейлист) с выбранного (по умолчанию — первого готового); дальше — только из этого набора. */
  const playQueue = useCallback((ids: string[], label: string, startId?: string) => {
    const ready = new Set(tracksRef.current.filter(t => t.status === 'ready').map(t => t.id))
    const list = ids.filter(id => ready.has(id))
    if (list.length === 0) return
    const start0 = startId && list.includes(startId) ? startId : list[0]
    engine.init()
    setQueue({ ids: list, label })
    playedRef.current = new Set(); shuffleCache.current = null
    if (start0 === currentRef.current) { if (!playingRef.current) start(start0, engine.getPosition() || 0) }
    else goTo(start0, true)
  }, [engine, goTo, start])

  const clearQueue = useCallback(() => { setQueue(null); playedRef.current = new Set(currentRef.current ? [currentRef.current] : []); shuffleCache.current = null }, [])

  const togglePlay = useCallback(() => {
    const id = currentRef.current
    const t = tracksRef.current.find(x => x.id === id)
    if (!id || t?.status !== 'ready') return
    if (playingRef.current) { engine.pause(); setPlayingBoth(false); setPosition(engine.getPosition()) }
    else start(id)
  }, [engine, start])

  const next = useCallback(() => {
    const to = peekNext(false)
    if (to && to !== currentRef.current) goTo(to, playingRef.current)
    else { engine.seek(0); setPosition(0) }
  }, [engine, goTo, peekNext])

  const prev = useCallback(() => {
    if (engine.getPosition() > 3) { engine.seek(0); setPosition(0); return }
    const ids = readyIds()
    if (shuffleRef.current) {
      while (historyRef.current.length) {
        const id = historyRef.current[historyRef.current.length - 1]
        historyRef.current = historyRef.current.slice(0, -1)
        if (ids.includes(id)) { goTo(id, playingRef.current, true); return }
      }
      engine.seek(0); setPosition(0); return
    }
    const i = ids.indexOf(currentRef.current ?? '')
    if (i < 0 || ids.length < 2) { engine.seek(0); setPosition(0); return }
    goTo(ids[(i - 1 + ids.length) % ids.length], playingRef.current)
  }, [engine, goTo])

  const toggleShuffle = useCallback(() => {
    shuffleCache.current = null
    playedRef.current = new Set(currentRef.current ? [currentRef.current] : [])
    setShuffle(s => !s)
  }, [])
  const cycleRepeat = useCallback(() => setRepeat(r => (r === 'none' ? 'all' : r === 'all' ? 'one' : 'none')), [])

  const seek = useCallback((t: number) => { engine.seek(t); setPosition(t); setSeekCount(c => c + 1) }, [engine])
  const setVolume = useCallback((v: number) => setVolumeState(v), [])

  const remove = useCallback((id: string) => {
    const removed = tracksRef.current.find(t => t.id === id)
    if (removed?.cover) URL.revokeObjectURL(removed.cover)
    const rest = tracksRef.current.filter(t => t.id !== id)
    const wasCurrent = id === currentRef.current
    engine.unload(id)
    playedRef.current.delete(id); shuffleCache.current = null
    const q = queueRef.current
    if (q) { const ids = q.ids.filter(x => x !== id); setQueue(ids.length > 0 ? { ...q, ids } : null) }
    tracksRef.current = rest
    setTracks(rest)
    if (wasCurrent) {
      setPlayingBoth(false); setPosition(0)
      const nextId = rest.find(t => t.status === 'ready')?.id ?? rest[0]?.id ?? null
      currentRef.current = nextId; setCurrentId(nextId)
      engine.cue(nextId)
    }
  }, [engine])

  const dismissNotice = useCallback(() => setNotice(null), [])

  const setSpeed = useCallback((v: number) => setSpeedState(Math.min(Math.max(Math.round(v * 100) / 100, MIN_RATE), MAX_RATE)), [])

  const setSleep = useCallback((mode: SleepMode, minutes = 0) => {
    engine.setSleepTimer(mode, minutes)
    setSleepState(engine.getSleep())
  }, [engine])
  // пока таймер идёт, раз в секунду обновляем остаток
  useEffect(() => {
    if (sleep.mode === 'off') return
    const t = window.setInterval(() => setSleepState(engine.getSleep()), 1000)
    return () => window.clearInterval(t)
  }, [sleep.mode, engine])

  /** Прикрепляет файл субтитров (.srt/.vtt) к видео; null — открепляет. */
  const attachSubtitle = useCallback((id: string, file: File | null) => {
    patch(id, { subtitle: file ?? undefined })
  }, [patch])

  /** Полностью очищает библиотеку (и сохранённые файлы). */
  const clearLibrary = useCallback(() => {
    engine.cue(null)
    setPlayingBoth(false); setPosition(0)
    tracksRef.current.forEach(t => { if (t.cover) URL.revokeObjectURL(t.cover); engine.unload(t.id) })
    tracksRef.current = []; setTracks([])
    currentRef.current = null; setCurrentId(null)
    playedRef.current = new Set(); historyRef.current = []; shuffleCache.current = null; setQueue(null)
  }, [engine])

  return { tracks, queue, playQueue, clearQueue, currentId, playing, position, volume, shuffle, repeat, notice, converting, convert, cancelConvert, addFiles, select, playNow, togglePlay, next, prev, toggleShuffle, cycleRepeat, seek, setVolume, remove, attachSubtitle, dismissNotice, clearLibrary, seekCount, speed, setSpeed, sleep, setSleep }
}
