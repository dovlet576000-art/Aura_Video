import type { ReactNode } from 'react'
import type { Track } from '@/types'
import { formatTime } from '@/utils/format'
import { cn } from '@/utils/cn'
import { Icon, Logo } from '@/components/ui/Icon'

interface Props {
  tracks: Track[]
  currentId: string | null
  playing: boolean
  onSelect: (id: string) => void
  onRemove?: (id: string) => void
  /** Свои кнопки справа (порядок в плейлисте и т. п.) */
  renderActions?: (t: Track, index: number) => ReactNode
  emptyText: string
  className?: string
}

const status = (t: Track): string => (t.status === 'decoding' ? 'Чтение файла…' : t.status === 'error' ? t.error ?? 'Ошибка' : t.artist)
const btn = 'grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/35 transition-colors hover:bg-white/10 hover:text-white'

export function TrackList({ tracks, currentId, playing, onSelect, onRemove, renderActions, emptyText, className }: Props) {
  if (tracks.length === 0) return <p className="px-1 py-6 text-center text-sm text-white/40">{emptyText}</p>
  return (
    <ul className={cn('space-y-1.5 overflow-y-auto overscroll-contain pr-1', className)}>
      {tracks.map((t, i) => {
        const active = t.id === currentId
        return (
          <li key={t.id} className={cn('group flex items-center gap-1 rounded-xl px-2 py-1.5 transition-colors', active ? 'bg-brand-600/20 ring-1 ring-brand-500/30' : 'hover:bg-white/[0.05]')}>
            <button onClick={() => onSelect(t.id)} disabled={t.status !== 'ready'} className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60">
              <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-graphite-700">
                {t.cover ? <img src={t.cover} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center"><Logo size={20} /></span>}
                <span className="absolute bottom-0.5 right-0.5 grid h-4 w-4 place-items-center rounded bg-black/65 text-white/90"><Icon name="video" size={10} /></span>
                {active && playing && <span className="absolute inset-0 grid place-items-center bg-black/40 text-brand-300"><Icon name="now" size={16} /></span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-sm', active && 'text-brand-200')}>{t.title}</span>
                <span className={cn('block truncate text-xs', t.status === 'error' ? 'text-amber-300' : 'text-white/45')}>{status(t)}</span>
              </span>
              <span className="text-xs tabular-nums text-white/45">{t.duration !== null ? formatTime(t.duration) : ''}</span>
            </button>
            {renderActions?.(t, i)}
            {onRemove && <button onClick={() => onRemove(t.id)} aria-label={`Удалить ${t.title}`} title="Удалить из библиотеки" className={btn}><Icon name="x" size={14} /></button>}
          </li>
        )
      })}
    </ul>
  )
}

export const trackActionButton = btn
