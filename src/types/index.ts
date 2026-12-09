export type TrackStatus = 'ready' | 'decoding' | 'error'
export interface Track {
  id: string
  /** Ключ для поиска дубликатов: имя|размер|дата изменения файла */
  key: string
  file: File
  addedAt: number
  title: string
  artist: string
  duration: number | null
  status: TrackStatus
  error?: string
  /** Размер кадра видео (0 — картинки нет) */
  width?: number
  height?: number
  /** Файл субтитров (.srt/.vtt), привязанный к видео */
  subtitle?: File
  /** Видео не открывается или без звука из-за кодека: его можно преобразовать в MP4 (H.264 + AAC) */
  convertible?: boolean
  /** Файл уже заменён преобразованной копией */
  converted?: boolean
  /** URL кадра-превью (blob:) */
  cover?: string
}
export type ReverbParamKey = 'amount' | 'decay' | 'preDelay' | 'roomSize' | 'diffusion' | 'damping' | 'width' | 'earlyReflections' | 'wetDry'
export type ReverbParams = Record<ReverbParamKey, number>
export interface ParamSpec { key: ReverbParamKey; label: string; min: number; max: number; step: number; unit: string; def: number }
