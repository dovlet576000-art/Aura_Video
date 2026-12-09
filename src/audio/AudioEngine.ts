/**
 * AudioEngine — единственный AudioContext приложения.
 * Источник → AudioGraph (Input Gain → EQ → ER → Reverb → Stereo → Wet/Dry → Limiter) → Output.
 */
import { AudioGraph } from './AudioGraph'
import { Limiter, loadLimiterWorklet } from './Limiter'
import { EarlyReflections } from './EarlyReflections'
import { StereoProcessor } from './StereoProcessor'
import { Equalizer } from './Equalizer'
import { AudioAnalyzer } from './AudioAnalyzer'
import { LoudnessMatcher } from './loudness'
import { LufsAnalyzer } from './LufsAnalyzer'
import type { LufsReading } from './lufs'
import { ReverbProcessor, loadReverbWorklet } from './ReverbProcessor'
import { ConvolutionReverb } from './ConvolutionReverb'
import { Virtualizer } from './Virtualizer'
import { Enhancer } from './Enhancer'
import { getHallBuffer } from './halls'
import type { HallEntry, SpaceMode } from './irManifest'
import type { VirtMode } from './virtMath'
import { DEFAULT_PARAMS, EQ_BANDS } from './params'
import { SLEEP_OFF, sleepStep, type SleepMode, type SleepState } from '@/utils/sleep'
import type { ReverbParams } from '@/types'

const FADE_IN = 0.25 // плавное начало при запуске воспроизведения
export const MIN_RATE = 0.5
export const MAX_RATE = 2
export class AudioEngine {
  private ctx: AudioContext | null = null
  private graph: AudioGraph | null = null
  private files = new Map<string, File>()
  private durations = new Map<string, number>()
  private playToken = 0
  private rate = 1
  private watcher: ReturnType<typeof setInterval> | null = null
  private sleep: SleepState = SLEEP_OFF
  private sleepFading = false
  private idleTicks = 0
  private currentId: string | null = null
  private playing = false
  private volume = 0.8
  private dsp = true
  private inputGainDb = 0
  private wetDry = 0.35
  private params: ReverbParams = DEFAULT_PARAMS
  private reverb: ReverbProcessor | null = null
  private conv: ConvolutionReverb | null = null
  private virt: Virtualizer | null = null
  private enh: Enhancer | null = null
  private enhProcess = 0
  private enhContour = 0
  private reverbReady = false // воркер FDN-реверберации загружен в текущем контексте
  private spaceMode: SpaceMode = 'algo'
  private hall: HallEntry | null = null
  private hallToken = 0
  private virtMode: VirtMode = 'off'
  private virtAmount = 0.6
  private er: EarlyReflections | null = null
  private stereo: StereoProcessor | null = null
  private eq: Equalizer | null = null
  private analyzer: AudioAnalyzer | null = null
  private matcher: LoudnessMatcher | null = null
  private lufs: LufsAnalyzer | null = null
  private loudnessMatch = true
  private eqGains: number[] = EQ_BANDS.map(() => 0)
  private dspInit: Promise<void> | null = null
  // ---- видео: один долгоживущий <video>, звук которого идёт через тот же граф DSP ----
  private video: HTMLVideoElement | null = null
  private videoHost: HTMLDivElement | null = null
  private videoSrc: MediaElementAudioSourceNode | null = null
  private videoFade: GainNode | null = null
  private videoId: string | null = null // трек, загруженный в элемент
  private videoUrl: string | null = null
  private subsUrl: string | null = null
  private subs = new Map<string, string>() // WebVTT по id трека
  private videoPauseTimer: ReturnType<typeof setTimeout> | null = null
  private silentChecked: string | null = null // трек, для которого уже проверили наличие звука
  /** Состояние воспроизведения изменилось снаружи (кнопка в «картинке в картинке», медиаклавиша, обрыв). */
  onMediaState: ((playing: boolean) => void) | null = null
  /** Трек не удалось проиграть (кодек, повреждённый файл). */
  /** fixable — причина в кодеке, видео можно преобразовать */
  onTrackError: ((id: string, msg: string, fixable?: boolean) => void) | null = null
  /** Видео играет, а звук не декодируется (AC3/DTS и т. п.) */
  onSilentAudio: ((id: string) => void) | null = null
  onEnded: (() => void) | null = null
  onError: ((msg: string) => void) | null = null
  /** Таймер сна остановил воспроизведение. */
  onSleepStop: (() => void) | null = null

  /** Создаёт контекст при первом вызове. Вызывать только из пользовательского действия. */
  private ensureContext(): AudioContext {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) throw new Error('Web Audio API не поддерживается этим браузером')
    const ctx = new Ctor({ latencyHint: 'playback' })
    this.matcher?.dispose()
    this.lufs?.dispose(); this.lufs = null
    this.analyzer?.dispose()
    this.graph?.dispose()
    // граф со встроенным лимитером создаётся сразу: звук работает, даже если AudioWorklet недоступен
    this.graph = new AudioGraph(ctx, { volume: this.volume, dsp: this.dsp, inputGainDb: this.inputGainDb, wetDry: this.wetDry })
    this.analyzer = new AudioAnalyzer(ctx, this.graph.output)
    const graph = this.graph
    this.matcher = new LoudnessMatcher(ctx, graph.rawTap, graph.processedTap, db => graph.setCompensationDb(db))
    this.matcher.enabled = this.loudnessMatch
    this.matcher.start()
    try { this.lufs = new LufsAnalyzer(ctx, graph.loudnessTap); this.lufs.start() } catch (e) { console.warn('AURA VIDEO: измеритель LUFS недоступен', e); this.lufs = null }
    this.reverb = null; this.conv = null; this.virt = null; this.enh = null; this.reverbReady = false; this.er = null; this.stereo = null; this.eq = null
    this.ctx = ctx
    this.dspInit = null
    this.attachVideo(ctx)
    this.watcher ??= setInterval(() => this.tick(), 200)
    return ctx
  }

  /** Анализатор выхода; null, пока не создан контекст (до первого действия пользователя). */
  getAnalyzer(): AudioAnalyzer | null { return this.analyzer }

  /** Граф доступен после первого действия пользователя (загрузка файла или Play). */
  getGraph(): AudioGraph | null { return this.graph }

  setDsp(on: boolean): void { this.dsp = on; this.graph?.setDsp(on) }
  setInputGainDb(db: number): void { this.inputGainDb = db; this.graph?.setInputGainDb(db) }
  setWetDry(mix: number): void { this.wetDry = mix; this.graph?.setWetDry(mix) }

  async resume(): Promise<void> {
    const ctx = this.ensureContext()
    if (ctx.state === 'suspended') await ctx.resume()
    await this.initDsp(ctx)
  }

  /** Подключает эффекты в граф (один раз на контекст). Каждый шаг независим: сбой воркера не отключает остальное. */
  private initDsp(ctx: AudioContext): Promise<void> {
    return (this.dspInit ??= (async () => {
      const graph = this.graph
      if (!graph || this.ctx !== ctx) return
      // эффекты на обычных узлах Web Audio — работают без AudioWorklet
      this.stereo = new StereoProcessor(ctx)
      graph.setSlot('stereo', this.stereo)
      this.enh = new Enhancer(ctx)
      graph.setSlot('enhancer', this.enh)
      this.enh.set(this.enhProcess, this.enhContour, true)
      this.eq = new Equalizer(ctx)
      graph.setSlot('equalizer', this.eq)
      this.eq.setGains(this.eqGains)
      this.er = new EarlyReflections(ctx)
      graph.setSlot('earlyReflections', this.er)
      this.virt = new Virtualizer(ctx)
      graph.setSlot('virtualizer', this.virt)
      this.virt.set(this.virtMode, this.virtAmount, true)
      this.applyParams()
      if (!ctx.audioWorklet) {
        this.applySpace()
        if (this.spaceMode === 'algo') this.onError?.('Алгоритмическая реверберация недоступна: AudioWorklet работает только на localhost или по https. Переключитесь на «Свёртку» в Студии — она работает без него.')
        return
      }
      try {
        await loadLimiterWorklet(ctx)
        if (this.graph === graph) graph.setSlot('limiter', new Limiter(ctx))
      } catch (e) { console.warn('AURA VIDEO: brickwall-лимитер недоступен, используется компрессор', e) }
      try {
        await loadReverbWorklet(ctx)
        if (this.graph !== graph || this.ctx !== ctx) return
        this.reverbReady = true
        this.applySpace()
      } catch (e) {
        console.error('AURA VIDEO: не удалось загрузить реверберацию', e)
        this.applySpace()
        if (this.spaceMode === 'algo') this.onError?.('Алгоритмическая реверберация недоступна: не удалось загрузить AudioWorklet. Попробуйте режим «Свёртка».')
      }
    })())
  }

  /** Выравнивание громкости обработанного сигнала с оригиналом (честное сравнение DSP вкл/выкл). */
  setLoudnessMatch(on: boolean): void { this.loudnessMatch = on; if (this.matcher) this.matcher.enabled = on }
  getCompensationDb(): number { return this.matcher?.currentDb ?? 0 }

  /** Громкость в LUFS (momentary / short-term / integrated); null, пока нет контекста или измеритель недоступен. */
  getLufs(): LufsReading | null { return this.lufs?.reading ?? null }
  resetLufs(): void { this.lufs?.reset() }

  setEqGains(gains: number[]): void { this.eqGains = gains; this.eq?.setGains(gains) }

  setReverbParams(p: ReverbParams): void { this.params = p; this.applyParams() }

  /** Режим пространства: алгоритмический (FDN) или свёртка с залом. */
  setSpaceMode(m: SpaceMode): void { this.spaceMode = m; this.applySpace() }
  /** Зал для свёртки; null — без изменений (каталог ещё не прочитан). */
  setHall(h: HallEntry | null): void { this.hall = h; if (h) void this.loadHall() }
  /** Виртуализация для наушников: режим и сила 0…1. */
  /** BBE-подобный блок: process и contour — 0…1. */
  setEnhancer(process: number, contour: number): void { this.enhProcess = process; this.enhContour = contour; this.enh?.set(process, contour) }
  setVirtualizer(mode: VirtMode, amount: number): void { this.virtMode = mode; this.virtAmount = amount; this.virt?.set(mode, amount) }

  /** Ставит в слот реверберации нужный движок. Слот при замене уничтожается, поэтому узлы создаются заново. */
  private applySpace(): void {
    const ctx = this.ctx, graph = this.graph
    if (!ctx || !graph) return
    if (this.spaceMode === 'conv') {
      if (!this.conv) { this.reverb = null; this.conv = new ConvolutionReverb(ctx); graph.setSlot('reverb', this.conv) }
      this.applyParams()
      void this.loadHall()
    } else if (this.reverbReady) {
      if (!this.reverb) { this.conv = null; this.reverb = new ReverbProcessor(ctx); graph.setSlot('reverb', this.reverb) }
      this.applyParams()
    } else if (this.conv) { this.conv = null; graph.setSlot('reverb', null) }
  }

  private async loadHall(): Promise<void> {
    const ctx = this.ctx, conv = this.conv, hall = this.hall
    if (!ctx || !conv || !hall) return
    const my = ++this.hallToken
    try {
      const buf = await getHallBuffer(ctx, hall)
      if (my === this.hallToken && this.conv === conv) conv.setBuffer(buf)
    } catch (e) {
      console.warn('AURA VIDEO: зал не загружен', e)
      if (my === this.hallToken) this.onError?.(`Не удалось загрузить зал «${hall.name}»: ${e instanceof Error ? e.message : 'ошибка'}`)
    }
  }

  private applyParams(): void {
    this.reverb?.setParams(this.params)
    this.conv?.setParams(this.params)
    this.er?.setParams(this.params)
    this.stereo?.setParams(this.params)
    this.setWetDry(this.params.wetDry / 100)
  }

  /** Запоминает файл видео. Воспроизведение идёт стримингом через <video>, целиком в память файл не загружается. */
  register(id: string, file: File, duration?: number | null): void {
    this.files.set(id, file)
    if (duration && duration > 0) this.durations.set(id, duration)
  }

  setDuration(id: string, duration: number): void { if (duration > 0) this.durations.set(id, duration) }

  /** Создаёт контекст и запускает загрузку DSP. Вызывать из действия пользователя. */
  init(): void {
    try { void this.initDsp(this.ensureContext()) } catch (e) { this.onError?.(e instanceof Error ? e.message : 'Ошибка аудио') }
  }

  /** Подменяет файл видео (после преобразования): старое видео выгружается, новое загрузится при выборе/запуске. */
  replaceFile(id: string, file: File, duration?: number | null): void {
    if (this.currentId === id) { this.playToken++; this.playing = false }
    if (this.videoId === id) this.unloadVideo()
    this.files.set(id, file)
    if (duration && duration > 0) this.durations.set(id, duration)
    if (this.silentChecked === id) this.silentChecked = null
  }

  unload(id: string): void {
    if (this.currentId === id) { this.playToken++; this.currentId = null; this.playing = false }
    if (this.videoId === id) this.unloadVideo()
    this.subs.delete(id)
    this.files.delete(id); this.durations.delete(id)
  }

  async play(id?: string, from?: number): Promise<void> {
    const token = ++this.playToken
    await this.resume()
    if (token !== this.playToken) return
    const target = id ?? this.currentId
    if (!target) throw new Error('Видео не выбрано')
    return this.playVideo(target, from, token)
  }

  pause(): void {
    this.playToken++ // отменяет ожидающий play()
    if (!this.playing) return
    this.pauseVideo()
  }

  /** Выбирает видео без воспроизведения, позиция 0 (первый кадр виден). */
  cue(id: string | null): void {
    this.playToken++
    this.playing = false; this.currentId = id
    if (id) { try { this.loadVideo(id) } catch { /* видео удалено */ } }
    else this.silenceVideo()
  }

  seek(t: number): void {
    const pos = Math.min(Math.max(t, 0), this.getDuration())
    if (this.video && this.videoId === this.currentId && this.currentId !== null) this.video.currentTime = pos
  }

  setVolume(v: number): void {
    this.volume = Math.min(Math.max(v, 0), 1)
    this.graph?.setVolume(this.volume)
  }

  getPosition(): number { return this.video && this.currentId !== null && this.videoId === this.currentId ? this.video.currentTime : 0 }

  getDuration(): number {
    if (this.video && this.currentId !== null && this.videoId === this.currentId && Number.isFinite(this.video.duration) && this.video.duration > 0) return this.video.duration
    return (this.currentId && this.durations.get(this.currentId)) || 0
  }

  get isPlaying(): boolean { return this.playing }

  /** Видео доиграно до конца. */
  private finishTrack(): void {
    this.playing = false
    if (this.sleep.mode === 'track') { // таймер сна «до конца видео»
      this.sleep = SLEEP_OFF
      this.onSleepStop?.()
      setTimeout(() => { this.sleepFading = false; this.graph?.fadeMaster(1, 0.05) }, 100)
      return
    }
    this.onEnded?.()
  }

  // ---------- скорость ----------

  /** Скорость 0.5–2×; тон голоса сохраняется (preservesPitch). */
  setRate(r: number): void {
    const v = Math.min(Math.max(Number.isFinite(r) ? r : 1, MIN_RATE), MAX_RATE)
    this.rate = v
    if (this.video) { this.video.playbackRate = v; this.video.preservesPitch = true }
  }
  getRate(): number { return this.rate }

  // ---------- таймер сна ----------

  /** 'time' — через minutes минут (последние 20 с затухание), 'track' — после текущего трека, 'off' — отмена. */
  setSleepTimer(mode: SleepMode, minutes = 0): void {
    this.cancelSleepFade()
    this.sleep = mode === 'time' && minutes > 0 ? { mode, endsAt: Date.now() + minutes * 60000 } : mode === 'track' ? { mode, endsAt: 0 } : SLEEP_OFF
  }

  getSleep(): { mode: SleepMode; remaining: number } {
    const st = sleepStep(this.sleep, Date.now(), this.trackRemaining())
    return { mode: this.sleep.mode, remaining: st.remaining }
  }

  private trackRemaining(): number { return Math.max(0, this.getDuration() - this.getPosition()) / this.rate }

  private cancelSleepFade(): void {
    if (!this.sleepFading) return
    this.sleepFading = false
    this.graph?.fadeMaster(1, 0.4)
  }

  private tick(): void {
    if (!this.ctx) return
    this.checkVideoAudio()
    // таймер сна
    if (this.sleep.mode === 'off') return
    this.idleTicks = this.playing ? 0 : this.idleTicks + 1
    const st = sleepStep(this.sleep, Date.now(), this.trackRemaining())
    if (this.playing && st.inFade && !this.sleepFading && this.graph) { this.sleepFading = true; this.graph.fadeMaster(0, Math.max(st.remaining, 0.2)) }
    else if (!this.playing && this.sleepFading && this.idleTicks >= 3) this.cancelSleepFade() // пользователь поставил паузу посреди затухания
    if (st.done) {
      const was = this.playing
      this.sleep = SLEEP_OFF
      if (was) { this.pause(); this.onSleepStop?.() }
      setTimeout(() => { this.sleepFading = false; this.graph?.fadeMaster(1, 0.05) }, 450)
    }
  }

  async dispose(): Promise<void> {
    if (this.watcher) { clearInterval(this.watcher); this.watcher = null }
    this.files.clear(); this.durations.clear()
    if (this.ctx && this.ctx.state !== 'closed') await this.ctx.close()
    this.matcher?.dispose(); this.matcher = null
    this.lufs?.dispose(); this.lufs = null
    this.analyzer?.dispose(); this.analyzer = null
    this.graph?.dispose(); this.graph = null
    this.reverb = null; this.conv = null; this.virt = null; this.enh = null; this.reverbReady = false; this.er = null; this.stereo = null; this.eq = null; this.dspInit = null
    this.ctx = null
    this.unloadVideo(); this.subs.clear()
    this.videoFade?.disconnect(); this.videoSrc?.disconnect(); this.videoFade = null; this.videoSrc = null
    this.video?.remove(); this.videoHost?.remove(); this.video = null; this.videoHost = null
  }

  // ---------- видео ----------

  /** Элемент <video> создаётся один раз и живёт в скрытом контейнере; сцена плеера временно забирает его к себе. */
  getVideoElement(): HTMLVideoElement {
    if (this.video) return this.video
    const el = document.createElement('video')
    el.playsInline = true
    el.preload = 'auto'
    el.controls = false
    el.disablePictureInPicture = false
    el.playbackRate = this.rate
    el.preservesPitch = true
    el.style.cssText = 'display:block;width:100%;height:100%;background:#000'
    el.addEventListener('ended', () => { if (this.currentId !== null && this.videoId === this.currentId) this.finishTrack() })
    // пауза/запуск снаружи (кнопки в окне «картинка в картинке», медиаклавиши). Собственные паузы движка сначала снимают this.playing.
    el.addEventListener('pause', () => {
      if (this.playing && this.currentId !== null && !el.ended) { this.playing = false; this.onMediaState?.(false) }
    })
    el.addEventListener('play', () => {
      if (!this.playing && this.currentId !== null && this.videoId === this.currentId) {
        this.playing = true
        void this.resume()
        this.videoFade?.gain.setTargetAtTime(1, this.ctx?.currentTime ?? 0, 0.02)
        this.onMediaState?.(true)
      }
    })
    el.addEventListener('error', () => {
      const id = this.videoId
      if (!id || !el.getAttribute('src')) return
      const code = el.error?.code
      const msg = code === 4
        ? 'Видео не поддерживается браузером (формат или кодек). Его можно преобразовать в MP4 (H.264 + AAC) кнопкой «Преобразовать».'
        : 'Не удалось воспроизвести видео: файл повреждён или недоступен'
      if (this.currentId === id) this.playing = false
      this.onMediaState?.(false)
      this.onTrackError?.(id, msg, code === 4)
    })
    const host = document.createElement('div')
    host.setAttribute('aria-hidden', 'true')
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;overflow:hidden;pointer-events:none'
    host.appendChild(el)
    document.body.appendChild(host)
    this.video = el; this.videoHost = host
    if (this.ctx) this.attachVideo(this.ctx)
    return el
  }

  /** Возвращает элемент в скрытый контейнер (перенос внутри одной задачи не ставит видео на паузу). */
  parkVideoElement(): void { if (this.video && this.videoHost && this.video.parentElement !== this.videoHost) this.videoHost.appendChild(this.video) }

  /** Звук видео → Fade → вход графа DSP. createMediaElementSource допускается один раз на элемент. */
  private attachVideo(ctx: AudioContext): void {
    if (!this.video || !this.graph) return
    if (this.videoSrc && this.videoSrc.context === ctx) return
    this.videoSrc = ctx.createMediaElementSource(this.video)
    this.videoFade = ctx.createGain()
    this.videoSrc.connect(this.videoFade).connect(this.graph.input)
  }

  private loadVideo(id: string): void {
    const el = this.getVideoElement()
    if (this.videoId === id && el.getAttribute('src')) return
    const file = this.files.get(id)
    if (!file) throw new Error('Трек удалён')
    this.unloadVideo()
    this.videoUrl = URL.createObjectURL(file)
    this.videoId = id
    this.silentChecked = null
    el.src = this.videoUrl
    el.playbackRate = this.rate; el.preservesPitch = true
    this.applySubtitles(this.subs.get(id) ?? null)
  }

  private unloadVideo(): void {
    if (this.videoPauseTimer) { clearTimeout(this.videoPauseTimer); this.videoPauseTimer = null }
    this.applySubtitles(null)
    if (this.video) { this.video.pause(); this.video.removeAttribute('src'); this.video.load() }
    if (this.videoUrl) { URL.revokeObjectURL(this.videoUrl); this.videoUrl = null }
    this.videoId = null
  }

  /** Останавливает видео без событий наружу (this.playing сбрасывает вызывающий). */
  private silenceVideo(): void {
    if (this.videoPauseTimer) { clearTimeout(this.videoPauseTimer); this.videoPauseTimer = null }
    this.playing = false
    this.video?.pause()
  }

  private async playVideo(target: string, from: number | undefined, token: number): Promise<void> {
    const ctx = this.ctx
    if (!ctx) return
    if (this.videoPauseTimer) { clearTimeout(this.videoPauseTimer); this.videoPauseTimer = null }
    this.currentId = target
    this.loadVideo(target)
    const el = this.getVideoElement()
    this.attachVideo(ctx)
    if (from !== undefined) el.currentTime = from
    else if (el.ended || (el.duration > 0 && el.currentTime >= el.duration - 0.05)) el.currentTime = 0
    const restart = this.playing
    const fade = this.videoFade
    if (fade) {
      const now = ctx.currentTime
      fade.gain.cancelScheduledValues(now)
      if (!restart) { fade.gain.setValueAtTime(0, now); fade.gain.linearRampToValueAtTime(1, now + FADE_IN) }
      else fade.gain.setTargetAtTime(1, now, 0.01)
    }
    this.playing = true
    try { await el.play() } catch (e) {
      if (token !== this.playToken) return // пауза или смена трека во время запуска
      this.playing = false
      throw e instanceof Error && e.name !== 'AbortError' ? new Error('Не удалось начать воспроизведение видео') : e
    }
  }

  private pauseVideo(): void {
    const ctx = this.ctx, fade = this.videoFade, el = this.video
    this.playing = false
    if (!el) return
    if (ctx && fade) {
      const now = ctx.currentTime
      fade.gain.cancelScheduledValues(now)
      fade.gain.setValueAtTime(fade.gain.value, now)
      fade.gain.linearRampToValueAtTime(0, now + 0.12)
      this.videoPauseTimer = setTimeout(() => { this.videoPauseTimer = null; if (!this.playing) el.pause() }, 130)
    } else el.pause()
  }

  /** Субтитры трека в формате WebVTT; null — убрать. Применяются, когда трек загружен в плеер. */
  setTrackSubtitles(id: string, vtt: string | null): void {
    if (vtt) this.subs.set(id, vtt); else this.subs.delete(id)
    if (this.videoId === id) this.applySubtitles(vtt)
  }

  private applySubtitles(vtt: string | null, label = 'Субтитры'): void {
    const el = this.video
    if (el) for (const t of Array.from(el.querySelectorAll('track'))) t.remove()
    if (this.subsUrl) { URL.revokeObjectURL(this.subsUrl); this.subsUrl = null }
    if (!el || !vtt) return
    this.subsUrl = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }))
    const tr = document.createElement('track')
    tr.kind = 'subtitles'; tr.label = label; tr.srclang = 'ru'; tr.src = this.subsUrl; tr.default = true
    el.appendChild(tr)
    tr.track.mode = 'showing'
  }
  hasSubtitles(): boolean { return this.subsUrl !== null }
  setSubtitlesVisible(on: boolean): void {
    const el = this.video
    if (el) for (const t of Array.from(el.textTracks)) t.mode = on ? 'showing' : 'hidden'
  }
  getSubtitlesVisible(): boolean { return !!this.video && Array.from(this.video.textTracks).some(t => t.mode === 'showing') }

  /** Если видео играет, а Chrome не декодировал ни байта звука (AC3/DTS и т. п.) — предупреждаем один раз на трек. */
  private checkVideoAudio(): void {
    const el = this.video, id = this.videoId
    if (!el || !id || !this.playing || this.currentId !== id || this.silentChecked === id || el.currentTime < 2) return
    const decoded = (el as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount
    if (typeof decoded !== 'number') { this.silentChecked = id; return } // браузер не даёт такой информации
    this.silentChecked = id
    if (decoded === 0) this.onError?.('В этом видео нет звука или его кодек не поддерживается браузером (например, AC3/DTS). Нажмите «Преобразовать» — звук будет перекодирован в AAC.')
    if (decoded === 0) this.onSilentAudio?.(id)
  }
}

let instance: AudioEngine | null = null
export const getEngine = (): AudioEngine => (instance ??= new AudioEngine())
