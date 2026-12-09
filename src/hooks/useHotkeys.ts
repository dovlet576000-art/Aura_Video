import { useEffect, useRef } from 'react'

export interface HotkeyActions {
  togglePlay: () => void
  seekBy: (dt: number) => void
  volumeBy: (d: number) => void
  next: () => void
  prev: () => void
  toggleDsp: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
}

export const HOTKEYS: { keys: string; action: string }[] = [
  { keys: 'Пробел', action: 'Играть / пауза' },
  { keys: '← →', action: 'Перемотка на 5 секунд' },
  { keys: '↑ ↓', action: 'Громкость' },
  { keys: 'N / P', action: 'Следующий / предыдущий трек' },
  { keys: 'D', action: 'DSP вкл / выкл' },
  { keys: 'S', action: 'Перемешать' },
  { keys: 'R', action: 'Повтор' },
  { keys: 'F', action: 'Видео: полный экран' },
  { keys: 'C', action: 'Видео: субтитры вкл / выкл' }
]

/** Горячие клавиши. Раскладка не важна (используются физические клавиши). Не срабатывают при вводе текста. */
export function useHotkeys(actions: HotkeyActions): void {
  const ref = useRef(actions)
  ref.current = actions
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t) {
        const tag = t.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return
        if (t.closest('[data-no-hotkeys]')) return
        if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return
      }
      const a = ref.current
      switch (e.code) {
        case 'Space': a.togglePlay(); break
        case 'ArrowLeft': a.seekBy(-5); break
        case 'ArrowRight': a.seekBy(5); break
        case 'ArrowUp': a.volumeBy(5); break
        case 'ArrowDown': a.volumeBy(-5); break
        case 'KeyN': a.next(); break
        case 'KeyP': a.prev(); break
        case 'KeyD': a.toggleDsp(); break
        case 'KeyS': a.toggleShuffle(); break
        case 'KeyR': a.cycleRepeat(); break
        case 'KeyF': window.dispatchEvent(new CustomEvent('aura:video', { detail: 'fullscreen' })); break
        case 'KeyC': window.dispatchEvent(new CustomEvent('aura:video', { detail: 'subtitles' })); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
