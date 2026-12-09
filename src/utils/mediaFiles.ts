/** Определение видеофайлов и субтитров; сопоставление субтитров с видео. */

// Контейнеры, которые приложение принимает. Что браузер не открывает сам (avi, wmv, flv, ts, mpg, vob…), преобразуется в MP4.
const VIDEO_EXTS = ['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'ogv', 'ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'vob', 'wmv', 'asf', 'flv', 'f4v', '3gp', '3g2', 'divx']
export const VIDEO_EXT = new RegExp(`\\.(${VIDEO_EXTS.join('|')})$`, 'i')
export const SUB_EXT = /\.(srt|vtt)$/i

export const ACCEPT = ['video/*', ...VIDEO_EXTS.map(e => `.${e}`), '.srt', '.vtt'].join(',')

interface Named { name: string; type: string }

export const isSubtitle = (f: Named): boolean => SUB_EXT.test(f.name)
export const isVideoFile = (f: Named): boolean => VIDEO_EXT.test(f.name) || f.type.startsWith('video/')

const base = (name: string): string => name.replace(/\.[^.]+$/, '').toLowerCase()

/**
 * Подбирает субтитры к видео по имени: «Фильм.mkv» ↔ «Фильм.srt» / «Фильм.ru.srt».
 * Если выбрано ровно одно видео и ровно один файл субтитров, они считаются парой независимо от имён.
 */
export function matchSubtitles<V extends Named, S extends Named>(videos: V[], subs: S[]): Map<V, S> {
  const out = new Map<V, S>()
  const free = new Set(subs)
  for (const v of videos) {
    const vb = base(v.name)
    const hit = [...free].find(s => { const sb = base(s.name); return sb === vb || sb.startsWith(vb + '.') })
    if (hit) { out.set(v, hit); free.delete(hit) }
  }
  if (videos.length === 1 && subs.length === 1 && out.size === 0) out.set(videos[0], subs[0])
  return out
}
