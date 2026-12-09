/** Управление с экрана блокировки, из шторки и гарнитуры (Media Session API). */
export interface MediaTrack { title: string; artist: string; cover?: string }
export interface MediaHandlers {
  play: () => void
  pause: () => void
  prev: () => void
  next: () => void
  seekTo: (t: number) => void
  seekBy: (dt: number) => void
}

const supported = (): boolean => typeof navigator !== 'undefined' && 'mediaSession' in navigator

/** 1 секунда тишины (WAV 8 кГц, 16 бит). Браузеры показывают системные кнопки только когда играет медиа-элемент. */
function silentWavUri(): string {
  const rate = 8000, samples = rate
  const buf = new ArrayBuffer(44 + samples * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + samples * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples * 2, true)
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 4096) bin += String.fromCharCode(...bytes.subarray(i, i + 4096))
  return `data:audio/wav;base64,${btoa(bin)}`
}

let silent: HTMLAudioElement | null = null
const ensureSilent = (): HTMLAudioElement => {
  if (!silent) { silent = new Audio(silentWavUri()); silent.loop = true }
  return silent
}

export function setPlaybackActive(active: boolean): void {
  if (!supported()) return
  navigator.mediaSession.playbackState = active ? 'playing' : 'paused'
  const el = ensureSilent()
  if (active) void el.play().catch(() => { /* автозапуск запрещён — не критично */ })
  else el.pause()
}

export function setMetadata(t: MediaTrack | null): void {
  if (!supported()) return
  navigator.mediaSession.metadata = t
    ? new MediaMetadata({ title: t.title, artist: t.artist, album: 'Aura Video', artwork: t.cover ? [{ src: t.cover, sizes: '512x512' }] : [] })
    : null
}

export function setPosition(position: number, duration: number, rate = 1): void {
  if (!supported() || !(duration > 0) || !Number.isFinite(duration)) return
  try { navigator.mediaSession.setPositionState({ duration, position: Math.min(Math.max(position, 0), duration), playbackRate: rate }) } catch { /* значения вне диапазона */ }
}

export function setHandlers(h: MediaHandlers | null): void {
  if (!supported()) return
  const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => { try { navigator.mediaSession.setActionHandler(action, fn) } catch { /* действие не поддерживается */ } }
  set('play', h ? () => h.play() : null)
  set('pause', h ? () => h.pause() : null)
  set('previoustrack', h ? () => h.prev() : null)
  set('nexttrack', h ? () => h.next() : null)
  set('seekto', h ? d => { if (typeof d.seekTime === 'number') h.seekTo(d.seekTime) } : null)
  set('seekbackward', h ? d => h.seekBy(-(d.seekOffset ?? 10)) : null)
  set('seekforward', h ? d => h.seekBy(d.seekOffset ?? 10) : null)
}
