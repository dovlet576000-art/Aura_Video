import type { Track } from '@/types'
import { formatTime } from '@/utils/format'
import { TrackList } from '@/components/player/TrackList'
import { Icon } from '@/components/ui/Icon'

interface Props {
  /** Видео, подходящие под поиск */
  tracks: Track[]
  total: number
  currentId: string | null
  playing: boolean
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onAdd: () => void
  query: string
}

export function Library({ tracks, total, currentId, playing, onSelect, onRemove, onAdd, query }: Props) {
  const duration = tracks.reduce((s, t) => s + (t.duration ?? 0), 0)
  const sub = total === 0 ? 'Пока пусто' : query ? `Найдено ${tracks.length} из ${total}` : `Видео: ${total} · ${formatTime(duration)}`
  return (
    <section className="panel space-y-4 p-5 lg:p-6" aria-label="Библиотека">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-2xl font-medium">Библиотека</h2>
          <p className="text-sm text-white/50">{sub}</p>
        </div>
        <button onClick={onAdd} className="flex shrink-0 items-center gap-2 rounded-full border border-brand-500/50 bg-brand-600/20 px-4 py-2 text-sm text-brand-200 transition-colors hover:bg-brand-600/30">
          <Icon name="plus" size={16} />Добавить файлы</button>
      </div>
      <TrackList tracks={tracks} currentId={currentId} playing={playing} onSelect={onSelect} onRemove={onRemove}
        emptyText={total === 0 ? 'Нажмите «Добавить файлы» и выберите видео (MP4, WebM, MKV…); вместе с ним можно выбрать субтитры .srt. Список живёт до перезагрузки страницы.' : 'Ничего не найдено'} className="max-h-[70vh]" />
    </section>
  )
}
