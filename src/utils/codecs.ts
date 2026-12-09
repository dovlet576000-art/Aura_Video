/**
 * Что делать с видео, которое браузер не открывает или проигрывает без звука.
 * Чистая логика без ffmpeg: разбор журнала ffmpeg, выбор «копировать или перекодировать», аргументы командной строки.
 * Одна и та же логика работает и в браузере (ffmpeg.wasm), и в установленной программе (встроенный ffmpeg).
 */

/** Предел размера файла для ffmpeg.wasm: он работает в 32-битной памяти (около 2 ГБ), а результат тоже хранится в памяти. В программе для Windows предела нет. */
export const MAX_CONVERT_BYTES = 1024 ** 3

export interface StreamInfo { video: string | null; audio: string | null; duration: number | null; /** 10 бит и больше на канал (HDR, «Hi10P») */ tenBit?: boolean }

/** Достаёт из вывода `ffmpeg -i`: кодек первой видеодорожки (без обложек), кодек первой звуковой дорожки, длительность, разрядность. */
export function parseStreams(log: string): StreamInfo {
  let video: string | null = null
  let audio: string | null = null
  let tenBit = false
  for (const line of log.split(/\r?\n/)) {
    const m = /Stream #\d+:\d+.*?:\s*(Video|Audio):\s*([A-Za-z0-9_]+)/.exec(line)
    if (!m) continue
    if (m[1] === 'Video') {
      if (!video && !/attached pic/i.test(line)) { video = m[2].toLowerCase(); tenBit = /(?:yuv|gbr|gray)[a-z0-9]*?1[0246][lb]e|\bp01[026]/i.test(line) }
    } else if (!audio) audio = m[2].toLowerCase()
  }
  const d = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(log)
  return { video, audio, duration: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null, tenBit }
}

// Кодеки, которые можно положить в MP4 без перекодирования, и их обозначения для canPlayType.
const VIDEO_COPY: Record<string, string> = { h264: 'avc1.640028', hevc: 'hvc1.1.6.L120.90', vp9: 'vp09.00.10.08', av1: 'av01.0.05M.08' }
// То же для 10-битного видео. H.264 High 10 («Hi10P», часто в аниме) браузеры не играют вообще — его всегда перекодируем.
const VIDEO_COPY_10: Record<string, string> = { hevc: 'hvc1.2.4.L120.90', vp9: 'vp09.02.10.10', av1: 'av01.0.05M.10' }
const AUDIO_COPY: Record<string, string> = { aac: 'mp4a.40.2', mp3: 'mp3', opus: 'opus', flac: 'flac', ac3: 'ac-3', eac3: 'ec-3' }
const has = (o: Record<string, string>, k: string | null): k is string => k !== null && Object.prototype.hasOwnProperty.call(o, k)

export type CanPlay = (mime: string) => boolean
/** Умеет ли этот браузер декодировать кодек (проверка через <video>). */
export const browserCanPlay: CanPlay = mime => document.createElement('video').canPlayType(`video/mp4; codecs="${mime}"`) !== ''

export interface Plan { copyVideo: boolean; copyAudio: boolean; hasAudio: boolean; hevcTag: boolean }

/** null — в файле нет видеодорожки. Копируем только то, что браузер точно умеет; остальное перекодируем. */
export function planConversion(info: StreamInfo, can: CanPlay): Plan | null {
  if (!info.video) return null
  const table = info.tenBit ? VIDEO_COPY_10 : VIDEO_COPY
  const copyVideo = has(table, info.video) && can(table[info.video])
  const copyAudio = has(AUDIO_COPY, info.audio) && can(AUDIO_COPY[info.audio])
  return { copyVideo, copyAudio, hasAudio: info.audio !== null, hevcTag: copyVideo && info.video === 'hevc' }
}

/** Как перекодировать видео в H.264. По умолчанию — как в браузере (медленный программный кодировщик, до 720p). */
export interface BuildOptions {
  /** Кодировщик ffmpeg: libx264 (процессор), h264_nvenc / h264_qsv / h264_amf / h264_videotoolbox (видеокарта), libopenh264 */
  encoder?: string
  /** Максимальная ширина кадра */
  maxWidth?: number
}

const x264 = (hq: boolean): string[] => ['-c:v', 'libx264', '-preset', hq ? 'veryfast' : 'ultrafast', '-crf', hq ? '20' : '24']
function encoderArgs(encoder: string, hq: boolean): string[] {
  switch (encoder) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0']
    case 'h264_qsv': return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '23']
    case 'h264_amf': return ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '24']
    case 'h264_videotoolbox': return ['-c:v', 'h264_videotoolbox', '-q:v', '60']
    case 'libopenh264': return ['-c:v', 'libopenh264', '-b:v', '6M']
    default: return x264(hq)
  }
}

/** Аргументы ffmpeg: первая видеодорожка и первая звуковая; видео — в H.264 (по умолчанию до 720p), звук — в стерео AAC. */
export function buildArgs(input: string, output: string, plan: Plan, opts: BuildOptions = {}): string[] {
  const native = opts.encoder !== undefined
  const width = opts.maxWidth ?? 1280
  const args = ['-hide_banner', '-i', input, '-map', '0:v:0']
  if (plan.hasAudio) args.push('-map', '0:a:0')
  if (plan.copyVideo) args.push('-c:v', 'copy', ...(plan.hevcTag ? ['-tag:v', 'hvc1'] : []))
  else args.push(...encoderArgs(opts.encoder ?? 'libx264', native), '-vf', `scale='trunc(min(${width},iw)/2)*2':-2,format=yuv420p`)
  if (!plan.hasAudio) args.push('-an')
  else if (plan.copyAudio) args.push('-c:a', 'copy')
  else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2')
  if (native) args.push('-movflags', '+faststart')
  args.push('-sn', '-dn', '-y', output)
  return args
}

export const outputName = (name: string): string => `${name.replace(/\.[^.]+$/, '') || 'video'}.mp4`

/** Короткое описание того, что будет сделано (для строки состояния). */
export function describePlan(plan: Plan, encoder?: string): string {
  if (!plan.copyVideo) {
    if (encoder === undefined) return 'Перекодирование видео в H.264 — это долго'
    return encoder === 'libx264' || encoder === 'libopenh264' ? 'Перекодирование видео в H.264' : 'Перекодирование видео в H.264 (на видеокарте)'
  }
  if (plan.hasAudio && !plan.copyAudio) return 'Перекодирование звука в AAC'
  return 'Упаковка в MP4'
}
