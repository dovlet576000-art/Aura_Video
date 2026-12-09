/** Мост к установленной программе (Electron). В обычном браузере window.auraNative нет, и всё работает как раньше. */
export interface NativeConvertJob { id: string; input: string; args: string[] }
export interface AuraNative {
  platform: string
  /** Путь к файлу на диске; пустая строка, если файл не с диска (например, уже преобразованный) */
  pathFor(file: File): string
  /** Журнал `ffmpeg -i` */
  probe(path: string): Promise<string>
  /** Лучший кодировщик H.264: видеокарта или процессор */
  encoder(): Promise<string>
  /** В args вместо путей стоят «{{IN}}» и «{{OUT}}» */
  convert(job: NativeConvertJob): Promise<{ url: string; size: number }>
  cancel(id: string): void
  release(id: string): void
  onProgress(cb: (id: string, seconds: number) => void): () => void
}
declare global { interface Window { auraNative?: AuraNative } }

export const getNative = (): AuraNative | null => (typeof window !== 'undefined' && window.auraNative) || null
