import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PlayerApi } from '@/hooks/usePlayer'
import type { Track } from '@/types'
import { getEngine } from '@/audio/AudioEngine'
import { decodeSubtitleBytes, toVtt } from '@/utils/subtitles'
import { formatTime } from '@/utils/format'
import { cn } from '@/utils/cn'
import { lookToFilter } from '@/utils/videoLook'
import { useVideoLook } from '@/hooks/useVideoLook'
import { Icon, Logo } from '@/components/ui/Icon'
import { PlayerTools } from './PlayerTools'

const HIDE_MS = 2800
/** Заставка с названием показывается один раз на видео (переживает смену экранов). */
let lastIntro: string | null = null
const INTRO_MS = 4200
const round = 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/85 transition-colors hover:bg-white/15 disabled:opacity-30'

/**
 * Сцена видео. Сам <video> принадлежит AudioEngine (его звук идёт через цепочку DSP) и только «одалживается» сюда:
 * при уходе с экрана элемент возвращается в скрытый контейнер, так что воспроизведение не прерывается.
 */
export function VideoStage({ player: p, track }: { player: PlayerApi; track: Track }) {
  const engine = getEngine()
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const hideTimer = useRef<number | null>(null)
  const clickTimer = useRef<number | null>(null)
  const [fs, setFs] = useState(false)
  const [fill, setFill] = useState(false)
  const [awake, setAwake] = useState(true)
  const [subsOn, setSubsOn] = useState(true)
  const [scrub, setScrub] = useState<number | null>(null)
  const [menu, setMenu] = useState(false)
  const [intro, setIntro] = useState(false)
  const look = useVideoLook()
  const hasPicture = (track.width ?? 1) > 0
  const subtitle = track.subtitle

  // заставка: название видео при старте (не при продолжении с середины)
  useEffect(() => {
    if (!p.playing || lastIntro === track.id) return
    const fresh = p.position < 3
    lastIntro = track.id
    if (fresh) setIntro(true)
  }, [p.playing, track.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // скрытие по таймеру: свой эффект, чтобы пауза и повторный запуск эффектов (StrictMode) не отменяли его
  useEffect(() => {
    if (!intro) return
    const t = window.setTimeout(() => setIntro(false), INTRO_MS)
    return () => window.clearTimeout(t)
  }, [intro])
  useEffect(() => { setIntro(false); setMenu(false) }, [track.id])

  // забираем <video> у движка на время показа сцены
  useLayoutEffect(() => {
    const el = engine.getVideoElement()
    stage.current?.appendChild(el)
    return () => engine.parkVideoElement()
  }, [engine])

  useEffect(() => { engine.getVideoElement().poster = track.cover ?? '' }, [engine, track.cover, track.id])
  useEffect(() => { engine.getVideoElement().style.filter = lookToFilter(look) }, [engine, look])
  useEffect(() => { engine.getVideoElement().style.objectFit = fill ? 'cover' : 'contain' }, [engine, fill])

  // субтитры, привязанные к треку (.srt в Windows-1251 тоже читаются)
  useEffect(() => {
    let alive = true
    if (!subtitle) { engine.setTrackSubtitles(track.id, null); return }
    void subtitle.arrayBuffer().then(buf => {
      if (!alive) return
      engine.setTrackSubtitles(track.id, toVtt(decodeSubtitleBytes(buf)))
      engine.setSubtitlesVisible(subsOn)
    }).catch(() => undefined)
    return () => { alive = false }
  }, [engine, track.id, subtitle]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { engine.setSubtitlesVisible(subsOn) }, [engine, subsOn, subtitle])

  useEffect(() => {
    const onFs = () => setFs(document.fullscreenElement === box.current)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    else void box.current?.requestFullscreen?.().catch(() => undefined)
  }
  const togglePip = () => {
    const el = engine.getVideoElement()
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined)
    else if (document.pictureInPictureEnabled) void el.requestPictureInPicture().catch(() => undefined)
  }

  // горячие клавиши F / C приходят событием из useHotkeys
  useEffect(() => {
    const on = (e: Event) => {
      const what = (e as CustomEvent<string>).detail
      if (what === 'fullscreen') toggleFullscreen()
      else if (what === 'subtitles' && subtitle) setSubsOn(v => !v)
    }
    window.addEventListener('aura:video', on)
    return () => window.removeEventListener('aura:video', on)
  }, [subtitle])

  const wake = () => {
    setAwake(true)
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setAwake(false), HIDE_MS)
  }
  useEffect(() => () => { if (hideTimer.current) window.clearTimeout(hideTimer.current); if (clickTimer.current) window.clearTimeout(clickTimer.current) }, [])

  const controlsVisible = awake || !p.playing || menu
  const duration = track.duration ?? 0
  const shown = scrub ?? p.position
  const commit = () => { if (scrub !== null) { p.seek(scrub); setScrub(null) } }

  const onSurfaceClick = () => {
    wake()
    if (clickTimer.current) window.clearTimeout(clickTimer.current)
    clickTimer.current = window.setTimeout(() => { clickTimer.current = null; p.togglePlay() }, 220)
  }
  const onSurfaceDouble = () => {
    if (clickTimer.current) { window.clearTimeout(clickTimer.current); clickTimer.current = null }
    toggleFullscreen()
  }

  const repeatLabel = p.repeat === 'none' ? 'выкл' : p.repeat === 'all' ? 'все видео' : 'одно видео'
  const fade = cn('transition-opacity duration-200', controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0')

  return (
    <div ref={box} onMouseMove={wake} onTouchStart={wake}
      className={cn('group relative w-full select-none overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)]',
        // картинка занимает всю высоту экрана под шапкой; в полноэкранном режиме — весь экран
        'h-[calc(100dvh-8.5rem)] min-h-[20rem] [&:fullscreen]:h-full [&:fullscreen]:rounded-none [&:fullscreen]:border-0', !controlsVisible && 'cursor-none')}>
      <div ref={stage} className="absolute inset-0" />

      {!hasPicture && <div className="pointer-events-none absolute inset-0 grid place-items-center text-white/40"><Logo size={72} /></div>}

      {/* поверхность для кликов: пауза, двойной клик — полный экран */}
      <button type="button" onClick={() => { setMenu(false); onSurfaceClick() }} onDoubleClick={onSurfaceDouble} aria-label={p.playing ? 'Пауза' : 'Играть'} className="absolute inset-0 h-full w-full cursor-[inherit] bg-transparent" />

      {!p.playing && !intro && (
        <span className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm"><Icon name="play" size={28} /></span>
        </span>)}

      {/* заставка: название видео в начале */}
      <div aria-hidden={!intro} className={cn('pointer-events-none absolute inset-0 grid place-items-center bg-black/55 px-6 transition-opacity duration-700', intro ? 'opacity-100' : 'opacity-0')}>
        <div className="max-w-4xl text-center">
          <h2 className="line-clamp-3 font-serif text-3xl font-medium tracking-wide text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.8)] sm:text-5xl">{track.title}</h2>
          <div className="mx-auto mt-5 h-px w-24 bg-gradient-to-r from-transparent via-brand-300/80 to-transparent" />
        </div>
      </div>

      {/* верх: субтитры, масштаб, PiP, полный экран, скорость и таймер сна */}
      <div className={cn('absolute inset-x-0 top-0 flex items-center justify-end gap-1 bg-gradient-to-b from-black/70 to-transparent p-2', fade)}>
        <input ref={fileInput} type="file" accept=".srt,.vtt" hidden onChange={e => { const f = e.target.files?.[0]; if (f) p.attachSubtitle(track.id, f); e.target.value = '' }} />
        <button type="button" onClick={() => fileInput.current?.click()} className={round} aria-label="Загрузить субтитры" title="Загрузить субтитры (.srt, .vtt)"><Icon name="plus" size={17} /></button>
        <button type="button" onClick={() => setSubsOn(v => !v)} disabled={!subtitle} aria-pressed={subtitle ? subsOn : false} className={cn(round, subtitle && subsOn && 'bg-brand-600/40 text-brand-200')} aria-label="Субтитры" title={subtitle ? `Субтитры: ${subtitle.name} (C)` : 'Субтитры не загружены'}><Icon name="captions" size={18} /></button>
        <button type="button" onClick={() => setFill(v => !v)} aria-pressed={fill} className={cn(round, fill && 'bg-brand-600/40 text-brand-200')} aria-label="Заполнить экран" title={fill ? 'Показать целиком' : 'Заполнить экран (обрезает края)'}><Icon name="fit" size={18} /></button>
        <button type="button" onClick={() => setMenu(v => !v)} aria-expanded={menu} className={cn(round, (menu || p.speed !== 1 || p.sleep.mode !== 'off') && 'bg-brand-600/40 text-brand-200')} aria-label="Скорость и таймер сна" title="Скорость и таймер сна"><Icon name="settings" size={18} /></button>
        {typeof document !== 'undefined' && document.pictureInPictureEnabled && <button type="button" onClick={togglePip} className={round} aria-label="Картинка в картинке" title="Картинка в картинке"><Icon name="pip" size={18} /></button>}
        <button type="button" onClick={toggleFullscreen} className={round} aria-label={fs ? 'Выйти из полноэкранного режима' : 'Во весь экран'} title={fs ? 'Выйти (F, Esc)' : 'Во весь экран (F)'}><Icon name={fs ? 'fullscreen-exit' : 'fullscreen'} size={18} /></button>
      </div>

      {menu && (
        <div className="absolute right-2 top-14 z-10 max-h-[calc(100%-9rem)] w-[min(20rem,calc(100%-1rem))] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-black/90 p-4 text-white">
          <PlayerTools player={p} />
        </div>)}

      {/* низ: перемотка, переключение, громкость — прямо на картинке */}
      <div className={cn('absolute inset-x-0 bottom-0 space-y-1 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-3 pt-10 sm:px-5', fade)}>
        <div className="flex items-center gap-3">
          <span className="w-12 text-right text-xs tabular-nums text-white/85">{formatTime(shown)}</span>
          <input type="range" aria-label="Перемотка" min={0} max={duration || 1} step={0.1} value={Math.min(shown, duration || 1)}
            onChange={e => setScrub(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
          <span className="w-12 text-xs tabular-nums text-white/85">{formatTime(duration)}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex items-center gap-1">
            <button type="button" onClick={p.toggleShuffle} aria-pressed={p.shuffle} aria-label="Перемешать" title="Перемешать (S)" className={cn(round, p.shuffle && 'bg-brand-600/40 text-brand-200')}><Icon name="shuffle" size={17} /></button>
            <button type="button" onClick={p.cycleRepeat} aria-pressed={p.repeat !== 'none'} aria-label={`Повтор: ${repeatLabel}`} title={`Повтор: ${repeatLabel} (R)`} className={cn(round, p.repeat !== 'none' && 'bg-brand-600/40 text-brand-200')}><Icon name={p.repeat === 'one' ? 'repeat-one' : 'repeat'} size={17} /></button>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <button type="button" className={round} onClick={p.prev} aria-label="Предыдущее видео" title="Предыдущее (P)"><Icon name="prev" size={20} /></button>
            <button type="button" className={round} onClick={() => p.seek(Math.max(0, p.position - 10))} aria-label="Назад на 10 секунд" title="−10 с"><Icon name="back10" size={22} /></button>
            <button type="button" className="glow grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-500 text-onbrand transition-transform hover:scale-105" onClick={p.togglePlay} aria-label={p.playing ? 'Пауза' : 'Играть'}><Icon name={p.playing ? 'pause' : 'play'} size={22} /></button>
            <button type="button" className={round} onClick={() => p.seek(Math.min(duration, p.position + 10))} aria-label="Вперёд на 10 секунд" title="+10 с"><Icon name="fwd10" size={22} /></button>
            <button type="button" className={round} onClick={p.next} aria-label="Следующее видео" title="Следующее (N)"><Icon name="next" size={20} /></button>
          </div>
          <div className="flex w-32 items-center gap-2 text-white/85 sm:w-44">
            <Icon name="volume" size={16} />
            <input type="range" aria-label="Громкость" min={0} max={100} value={p.volume} onChange={e => p.setVolume(Number(e.target.value))} />
            <span className="w-7 text-right text-xs tabular-nums text-brand-300">{p.volume}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
