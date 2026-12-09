import type { PlayerApi } from '@/hooks/usePlayer'
import type { Track } from '@/types'
import { Icon } from '@/components/ui/Icon'

const btn = 'shrink-0 rounded-full border border-amber-200/40 px-3 py-1 text-xs text-amber-100 transition-colors hover:bg-amber-200/15'

/** Строка сообщений над плеером: предупреждения, кнопка «Преобразовать» и ход преобразования с отменой. */
export function NoticeBar({ player: p, current }: { player: PlayerApi; current: Track | undefined }) {
  const job = p.converting
  if (!job && !p.notice) return null
  const title = job ? p.tracks.find(t => t.id === job.id)?.title ?? '' : ''
  const pct = job ? Math.round(job.progress * 100) : 0
  return (
    <div role="status" className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-4 py-2.5 text-sm text-amber-200">
      <div className="flex items-start justify-between gap-3">
        <span>{job ? `Преобразование «${title}»: ${pct}% · ${job.stage}` : p.notice}</span>
        <div className="flex shrink-0 items-center gap-2">
          {job
            ? <button onClick={p.cancelConvert} className={btn}>Отмена</button>
            : <>
                {current?.convertible && <button onClick={() => void p.convert(current.id)} className={btn}>Преобразовать</button>}
                <button onClick={p.dismissNotice} aria-label="Закрыть сообщение" className="text-amber-200/70 hover:text-amber-100"><Icon name="x" size={15} /></button>
              </>}
        </div>
      </div>
      {job && <div className="mt-2 h-1 overflow-hidden rounded-full bg-amber-200/20"><div className="h-full bg-amber-200/80 transition-[width]" style={{ width: `${pct}%` }} /></div>}
    </div>
  )
}
