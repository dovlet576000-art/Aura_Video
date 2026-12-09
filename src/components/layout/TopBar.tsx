import { useEffect, useMemo, useRef, useState } from 'react'
import type { Track } from '@/types'
import { cn } from '@/utils/cn'
import { formatTime } from '@/utils/format'
import { Icon, Logo, type IconName } from '@/components/ui/Icon'
import { greetingFor } from '@/utils/greeting'

export type View = 'now' | 'studio' | 'library' | 'settings'
export const NAV: { id: View; label: string; icon: IconName }[] = [
  { id: 'now', label: 'Плеер', icon: 'video' },
  { id: 'studio', label: 'Студия', icon: 'studio' },
  { id: 'library', label: 'Библиотека', icon: 'library' },
  { id: 'settings', label: 'Настройки', icon: 'settings' }
]

interface Props {
  view: View; onView: (v: View) => void
  userName: string; query: string; onQuery: (q: string) => void; dsp: boolean; onDsp: (v: boolean) => void; onAdd: () => void
  tracks: Track[]; currentId: string | null; playing: boolean
  /** Выбор в выпадающем списке: трек сразу начинает играть */
  onPlay: (id: string) => void
}

const MAX_RESULTS = 30

export function TopBar({ view, onView, userName, query, onQuery, dsp, onDsp, onAdd, tracks, currentId, playing, onPlay }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const q = query.trim().toLowerCase()

  // результаты считаются на каждый ввод — список обновляется в реальном времени
  const results = useMemo(() => {
    if (!q) return []
    return tracks.filter(t => t.status === 'ready' && `${t.title} ${t.artist}`.toLowerCase().includes(q)).slice(0, MAX_RESULTS)
  }, [tracks, q])
  const shown = open && q.length > 0

  useEffect(() => { setHi(0) }, [q])
  useEffect(() => {
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [])

  const pick = (id: string) => { onPlay(id); onQuery(''); setOpen(false); input.current?.blur() }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { if (shown) setOpen(false); else onQuery(''); return }
    if (!shown || results.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(i => Math.min(i + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(results[hi].id) }
  }

  return (
    <header className="relative z-30 flex flex-wrap items-center gap-x-4 gap-y-3 lg:flex-nowrap">
      <div className="flex shrink-0 items-center gap-2.5">
        <Logo size={34} />
        <span className="leading-tight">
          <span className="block text-sm font-semibold tracking-[0.35em]">AURA</span>
          <span className="block text-[10px] tracking-[0.4em] text-white/45">VIDEO</span>
        </span>
      </div>

      <nav aria-label="Разделы" className="order-last -mx-1 flex w-full gap-1 overflow-x-auto px-1 lg:order-none lg:w-auto lg:overflow-visible">
        {NAV.map(n => (
          <button key={n.id} onClick={() => onView(n.id)} aria-current={view === n.id ? 'page' : undefined}
            className={cn('flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm transition-colors', view === n.id ? 'bg-brand-600/25 text-brand-200' : 'text-white/70 hover:bg-white/[0.06] hover:text-white')}>
            <Icon name={n.icon} size={16} />{n.label}
          </button>))}
      </nav>

      <p className="ml-auto hidden max-w-[14rem] truncate text-sm font-bold text-white/90 2xl:block">{greetingFor(new Date().getHours(), userName)}</p>
      <div ref={box} className="relative ml-auto min-w-0 flex-1 sm:max-w-xs 2xl:ml-0 2xl:flex-none 2xl:basis-72">
          <label className="relative flex items-center">
            <Icon name="search" size={15} className="pointer-events-none absolute left-3.5 text-white/40" />
            <input ref={input} value={query} onChange={e => { onQuery(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onKeyDown={onKey}
              type="search" placeholder="Поиск по видео" aria-label="Поиск по видео" autoComplete="off" enterKeyHint="search"
              role="combobox" aria-expanded={shown} aria-controls="search-results" aria-autocomplete="list"
              className="h-10 w-full rounded-full border border-white/10 bg-black/20 pl-10 pr-4 text-sm text-white placeholder:text-white/35 focus:border-brand-500/60 focus:outline-none" />
          </label>
          {shown && (
            <div id="search-results" role="listbox" aria-label="Результаты поиска"
              className="absolute inset-x-0 top-full z-40 mt-2 max-h-[min(58vh,22rem)] overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-graphite-900 p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)] md:min-w-[22rem]">
              {results.length === 0
                ? <p className="px-3 py-4 text-center text-sm text-white/45">Ничего не найдено</p>
                : results.map((t, i) => {
                    const active = t.id === currentId
                    return (
                      <button key={t.id} role="option" aria-selected={i === hi} onClick={() => pick(t.id)} onPointerEnter={() => setHi(i)}
                        className={cn('flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors', i === hi ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]', active && 'ring-1 ring-brand-500/30')}>
                        <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-graphite-700">
                          {t.cover ? <img src={t.cover} alt="" className="h-full w-full object-cover" /> : <Logo size={20} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn('block truncate text-sm', active && 'text-brand-200')}>{t.title}</span>
                          <span className="block truncate text-xs text-white/45">{active ? (playing ? 'Играет · ' : 'Пауза · ') : ''}{t.artist}</span>
                        </span>
                        <span className="text-xs tabular-nums text-white/45">{t.duration !== null ? formatTime(t.duration) : ''}</span>
                      </button>)
                  })}
            </div>)}
        </div>
      <button onClick={onAdd} aria-label="Добавить файлы" title="Добавить файлы"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white/80 transition-colors hover:border-brand-500/50 hover:text-brand-200"><Icon name="plus" size={18} /></button>
      <button onClick={() => onDsp(!dsp)} aria-pressed={dsp} title="Сравнить: обработка включена / оригинал"
        className={cn('h-10 shrink-0 rounded-full border px-4 text-sm transition-colors', dsp ? 'border-brand-400/60 bg-brand-600/25 text-brand-200' : 'border-white/15 text-white/60')}>
        DSP {dsp ? 'вкл' : 'выкл'}
      </button>
    </header>
  )
}
