import type { PlayerApi } from '@/hooks/usePlayer'
import { cn } from '@/utils/cn'
import { Logo } from '@/components/ui/Icon'
import { VideoStage } from './VideoStage'

/** Картинка плеера на всю высоту экрана; все органы управления — поверх неё (см. VideoStage). */
export function NowPlaying({ player: p, onAdd }: { player: PlayerApi; onAdd: () => void }) {
  const track = p.tracks.find(t => t.id === p.currentId)
  if (track?.status === 'ready') return <VideoStage player={p} track={track} />
  if (track?.status === 'error' && track.convertible) {
    const job = p.converting?.id === track.id ? p.converting : null
    return (
      <div className="relative grid h-[calc(100dvh-8.5rem)] min-h-[18rem] w-full place-items-center overflow-hidden rounded-2xl border border-white/10 bg-black/60 px-6">
        <div className="flex max-w-md flex-col items-center gap-4 text-center text-white/60">
          <Logo size={72} />
          <p className="text-sm">{track.error}</p>
          {job
            ? <p className="text-sm tabular-nums text-brand-300">{Math.round(job.progress * 100)}% · {job.stage}</p>
            : <button type="button" disabled={!!p.converting} onClick={() => void p.convert(track.id)} className="rounded-full bg-brand-500 px-5 py-2 text-sm font-medium text-onbrand transition-transform hover:scale-105 disabled:opacity-40">Преобразовать в MP4</button>}
        </div>
      </div>
    )
  }
  return (
    <button type="button" onClick={track ? undefined : onAdd} disabled={!!track} aria-label={track ? 'Видео загружается' : 'Добавить видео'}
      className={cn('relative grid h-[calc(100dvh-8.5rem)] min-h-[18rem] w-full place-items-center overflow-hidden rounded-2xl border border-white/10 bg-black/60', !track && 'cursor-pointer hover:border-brand-500/40')}>
      <span className="flex flex-col items-center gap-3 text-white/50">
        <Logo size={72} />
        <span className="text-sm">{!track ? 'Добавьте видео' : track.status === 'error' ? track.error ?? 'Ошибка' : 'Чтение файла…'}</span>
      </span>
    </button>
  )
}
