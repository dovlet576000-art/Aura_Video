/** Чтение сведений о видеофайле средствами браузера: длительность, размер кадра, кадр-обложка. */
export interface VideoInfo { duration: number | null; width: number; height: number; poster: Blob | null }

const POSTER_WIDTH = 480

/** Бросает ошибку, если браузер не смог открыть файл (формат/кодек не поддерживается или таймаут). */
export function probeVideo(file: Blob, timeoutMs = 15000): Promise<VideoInfo> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.preload = 'auto'; v.muted = true; v.playsInline = true
    let stage: 'meta' | 'frame' = 'meta'
    let info: VideoInfo = { duration: null, width: 0, height: 0, poster: null }
    const finish = (fn: () => void) => {
      window.clearTimeout(timer)
      v.onloadedmetadata = null; v.onseeked = null; v.onerror = null
      v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url)
      fn()
    }
    const timer = window.setTimeout(() => finish(() => (stage === 'frame' ? resolve(info) : reject(new Error('timeout')))), timeoutMs)
    v.onerror = () => finish(() => (stage === 'frame' ? resolve(info) : reject(new Error('unsupported'))))
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null
      info = { duration: d, width: v.videoWidth, height: v.videoHeight, poster: null }
      if (!v.videoWidth || !v.videoHeight) { finish(() => resolve(info)); return } // аудио без картинки
      stage = 'frame'
      v.currentTime = d ? Math.min(d * 0.1, 30) : 0 // не чёрный кадр с самого начала
    }
    v.onseeked = () => {
      try {
        const c = document.createElement('canvas')
        const w = Math.min(POSTER_WIDTH, v.videoWidth)
        c.width = w; c.height = Math.round(w * v.videoHeight / v.videoWidth)
        c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height)
        c.toBlob(b => finish(() => resolve({ ...info, poster: b })), 'image/jpeg', 0.82)
      } catch { finish(() => resolve(info)) }
    }
    v.src = url
  })
}
