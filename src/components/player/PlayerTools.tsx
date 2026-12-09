import type { PlayerApi } from '@/hooks/usePlayer'
import { SLEEP_MINUTES, SLEEP_FADE_TIME } from '@/utils/sleep'
import { formatTime } from '@/utils/format'
import { cn } from '@/utils/cn'
import { LOOK_PRESETS, LOOK_RANGE, sameLook, setVideoLook, type VideoLook } from '@/utils/videoLook'
import { useVideoLook } from '@/hooks/useVideoLook'

const SPEEDS = [0.75, 1, 1.25, 1.5]
const chip = (on: boolean) => cn('min-h-9 rounded-full border px-3 py-1.5 text-xs transition-colors', on ? 'border-brand-400/70 bg-brand-600/25 text-brand-200' : 'border-white/20 text-white/80 hover:bg-white/10')
const fmtSpeed = (v: number) => `${Number.isInteger(v * 10) ? v.toFixed(1) : v.toFixed(2)}×`

/** Скорость и таймер сна: содержимое всплывающего меню на картинке плеера. */
export function PlayerTools({ player: p }: { player: PlayerApi }) {
  const { sleep } = p
  const look = useVideoLook()
  const part = (k: keyof VideoLook, v: number) => setVideoLook({ ...look, [k]: v })
  const rows: { k: keyof VideoLook; label: string }[] = [{ k: 'brightness', label: 'Яркость' }, { k: 'contrast', label: 'Контраст' }, { k: 'saturation', label: 'Насыщенность' }]
  return (
    <div className="space-y-5">
      <section aria-label="Картинка">
        <div className="mb-2 flex items-center justify-between"><h3 className="section-label">Картинка</h3></div>
        <div className="flex flex-wrap gap-2">
          {LOOK_PRESETS.map(pr => <button key={pr.id} onClick={() => setVideoLook(pr.look)} aria-pressed={sameLook(look, pr.look)} className={chip(sameLook(look, pr.look))}>{pr.label}</button>)}
        </div>
        {rows.map(r => (
          <label key={r.k} className="mt-3 block">
            <span className="flex items-center justify-between text-xs text-white/80"><span>{r.label}</span><span className="tabular-nums text-brand-300">{look[r.k]}%</span></span>
            <input type="range" aria-label={r.label} min={LOOK_RANGE[r.k].min} max={LOOK_RANGE[r.k].max} step={1} value={look[r.k]} onChange={e => part(r.k, Number(e.target.value))} className="mt-1" />
          </label>))}
        <p className="mt-1.5 text-[11px] text-white/55">Меняет только изображение, не файл. Настройки запоминаются.</p>
      </section>

      <section aria-label="Скорость">
        <div className="mb-2 flex items-center justify-between"><h3 className="section-label">Скорость</h3><span className="text-xs tabular-nums text-brand-300">{fmtSpeed(p.speed)}</span></div>
        <div className="flex flex-wrap gap-2">
          {SPEEDS.map(s => <button key={s} onClick={() => p.setSpeed(s)} aria-pressed={p.speed === s} className={chip(p.speed === s)}>{fmtSpeed(s)}</button>)}
        </div>
        <input type="range" aria-label="Скорость воспроизведения" min={0.5} max={2} step={0.05} value={p.speed} onChange={e => p.setSpeed(Number(e.target.value))} className="mt-3" />
        <p className="mt-1.5 text-[11px] text-white/55">Тон голоса сохраняется. Сбрасывается при перезагрузке.</p>
      </section>

      <section aria-label="Таймер сна">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="section-label">Таймер сна</h3>
          {sleep.mode === 'time' && <span className="text-xs tabular-nums text-brand-300">{sleep.remaining <= SLEEP_FADE_TIME ? 'затухание…' : `осталось ${formatTime(sleep.remaining)}`}</span>}
          {sleep.mode === 'track' && <span className="text-xs text-brand-300">до конца видео</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => p.setSleep('off')} aria-pressed={sleep.mode === 'off'} className={chip(sleep.mode === 'off')}>Выкл</button>
          {SLEEP_MINUTES.map(m => <button key={m} onClick={() => p.setSleep('time', m)} className={chip(false)}>{m} мин</button>)}
          <button onClick={() => p.setSleep('track')} aria-pressed={sleep.mode === 'track'} className={chip(sleep.mode === 'track')}>До конца видео</button>
        </div>
        <p className="mt-1.5 text-[11px] text-white/55">Звук плавно затихает, и воспроизведение останавливается само.</p>
      </section>
    </div>
  )
}
