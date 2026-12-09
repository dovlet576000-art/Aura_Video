import { useEffect, useState } from 'react'
import { THEMES, MODES, toRgb, surfaces, type Scheme, type ThemeId, type ThemeMode } from '@/utils/themes'
import { HOTKEYS } from '@/hooks/useHotkeys'
import { cn } from '@/utils/cn'
import { Icon } from '@/components/ui/Icon'
import { MAX_USER_NAME, greetingFor } from '@/utils/greeting'

interface Props {
  theme: ThemeId
  onTheme: (t: ThemeId) => void
  mode: ThemeMode
  onMode: (m: ThemeMode) => void
  scheme: Scheme
  loudnessMatch: boolean
  onLoudnessMatch: (on: boolean) => void
  trackCount: number
  onClearLibrary: () => void
  onReset: () => void
  userName: string
  onUserName: (v: string) => void
}

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes > 1e9 ? 0 : 1)

export function SettingsView({ theme, onTheme, mode, onMode, scheme, loudnessMatch, onLoudnessMatch, trackCount, onClearLibrary, onReset, userName, onUserName }: Props) {
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    let alive = true
    void navigator.storage?.estimate?.().then(e => { if (alive && e.usage !== undefined && e.quota !== undefined) setUsage({ used: e.usage, quota: e.quota }) }).catch(() => undefined)
    return () => { alive = false }
  }, [trackCount])

  return (
    <div className="space-y-5">
      <section className="panel space-y-3 p-5 lg:p-6" aria-label="Имя">
        <div>
          <h2 className="font-serif text-2xl font-medium">Ваше имя</h2>
          <p className="text-sm text-white/50">Появится в приветствии наверху: «{greetingFor(new Date().getHours(), userName || 'Анна')}». Хранится только в этом браузере.</p>
        </div>
        <input value={userName} onChange={e => onUserName(e.target.value)} maxLength={MAX_USER_NAME} type="text" autoComplete="given-name" enterKeyHint="done"
          placeholder="Как к вам обращаться?" aria-label="Ваше имя"
          className="h-11 w-full max-w-sm rounded-xl border border-white/10 bg-black/20 px-4 text-sm text-white placeholder:text-white/35 focus:border-brand-500/60 focus:outline-none" />
      </section>

      <section className="panel space-y-3 p-5 lg:p-6" aria-label="Режим оформления">
        <div>
          <h2 className="font-serif text-2xl font-medium">Оформление</h2>
          <p className="text-sm text-white/50">Светлая или тёмная тема. «Как в системе» следует настройке телефона и меняется сама.</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 p-1" role="group" aria-label="Режим оформления">
          {MODES.map(m => (
            <button key={m.id} onClick={() => onMode(m.id)} aria-pressed={mode === m.id}
              className={cn('rounded-xl px-2 py-2.5 text-sm transition-colors', mode === m.id ? 'bg-brand-600/25 text-brand-200' : 'text-white/70 hover:bg-white/[0.06]')}>{m.label}</button>))}
        </div>
      </section>

      <section className="panel space-y-4 p-5 lg:p-6" aria-label="Цветовая палитра">
        <div>
          <h2 className="font-serif text-2xl font-medium">Цветовая палитра</h2>
          <p className="text-sm text-white/50">Меняет акцент и оттенок фона во всём приложении, включая графики.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" role="group" aria-label="Цветовая тема">
          {THEMES.map(t => {
            const s = surfaces(t.id, scheme)
            const active = theme === t.id
            return (
              <button key={t.id} onClick={() => onTheme(t.id)} aria-pressed={active}
                className={cn('relative overflow-hidden rounded-2xl border p-3 text-left transition-colors', active ? 'border-white/60' : 'border-white/10 hover:border-white/30')}
                style={{ backgroundColor: toRgb(s['900']) }}>
                <span className="mb-3 flex gap-1.5">
                  {([300, 400, 500, 600] as const).map(k => <span key={k} className="h-5 w-5 rounded-full" style={{ backgroundColor: toRgb(t.shades[k]) }} />)}
                </span>
                <span className="flex items-center justify-between text-sm">{t.label}{active && <Icon name="check" size={15} />}</span>
              </button>)
          })}
        </div>
      </section>

      <section className="panel space-y-3 p-5 lg:p-6" aria-label="Звук">
        <h2 className="font-serif text-2xl font-medium">Звук</h2>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm">Выравнивать громкость при сравнении DSP</p>
            <p className="text-xs text-white/50">Обработанный звук обычно громче оригинала, а ухо принимает громкость за качество. Включённое выравнивание делает сравнение честным.</p>
          </div>
          <button role="switch" aria-checked={loudnessMatch} aria-label="Выравнивать громкость" onClick={() => onLoudnessMatch(!loudnessMatch)}
            className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', loudnessMatch ? 'bg-brand-500' : 'bg-white/15')}>
            <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-onbrand shadow transition-all', loudnessMatch ? 'left-[22px]' : 'left-0.5')} />
          </button>
        </div>
      </section>

      <section className="panel space-y-3 p-5 lg:p-6" aria-label="Библиотека и данные">
        <h2 className="font-serif text-2xl font-medium">Библиотека и данные</h2>
        <p className="text-sm text-white/50">
          Музыка сохраняется в этом браузере и остаётся после перезагрузки. Файлы никуда не загружаются.
          Треков: {trackCount}{usage && ` · занято ${mb(usage.used)} МБ из ${mb(usage.quota)} МБ`}.
        </p>
        <div className="flex flex-wrap gap-2">
          {confirmClear
            ? <>
                <button onClick={() => { onClearLibrary(); setConfirmClear(false) }} className="rounded-full border border-amber-300/60 bg-amber-300/10 px-4 py-2 text-sm text-amber-200">Да, удалить все треки</button>
                <button onClick={() => setConfirmClear(false)} className="rounded-full border border-white/15 px-4 py-2 text-sm text-white/70">Отмена</button>
              </>
            : <button onClick={() => setConfirmClear(true)} disabled={trackCount === 0} className="rounded-full border border-white/15 px-4 py-2 text-sm text-white/80 transition-colors hover:border-amber-300/60 hover:text-amber-200 disabled:opacity-35">Очистить библиотеку</button>}
          <button onClick={onReset} className="rounded-full border border-white/15 px-4 py-2 text-sm text-white/80 transition-colors hover:border-amber-300/60 hover:text-amber-200">Сбросить настройки звука</button>
        </div>
      </section>

      <section className="panel space-y-3 p-5 lg:p-6" aria-label="Горячие клавиши">
        <h2 className="font-serif text-2xl font-medium">Горячие клавиши</h2>
        <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
          {HOTKEYS.map(h => (
            <div key={h.keys} className="flex items-center justify-between gap-3 text-sm">
              <dt className="text-white/70">{h.action}</dt>
              <dd><kbd className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-0.5 text-xs">{h.keys}</kbd></dd>
            </div>))}
        </dl>
      </section>
    </div>
  )
}
