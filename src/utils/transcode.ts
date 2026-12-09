/**
 * Преобразование видео в MP4 (H.264 + AAC) прямо в браузере через ffmpeg.wasm. Библиотека грузится только по требованию.
 * Файл читается по частям (WORKERFS), на сервер ничего не отправляется.
 */
import { MAX_CONVERT_BYTES, browserCanPlay, buildArgs, describePlan, outputName, parseStreams, planConversion } from './codecs'
import { getNative, type AuraNative } from './native'

export class ConvertError extends Error {}
export const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError'

export interface ConvertOptions { onProgress: (progress: number, stage: string) => void; signal?: AbortSignal }

/** Установленная программа: ffmpeg запускается как обычный процесс — без предела размера, быстрее, с видеокартой. */
async function convertNative(native: AuraNative, file: File, path: string, { onProgress, signal }: ConvertOptions): Promise<File> {
  const abort = () => new DOMException('Отменено', 'AbortError')
  if (signal?.aborted) throw abort()
  const id = crypto.randomUUID()
  let stop: (() => void) | null = null
  const onAbort = () => native.cancel(id)
  signal?.addEventListener('abort', onAbort)
  try {
    onProgress(0, 'Анализ файла…')
    const info = parseStreams(await native.probe(path))
    const plan = planConversion(info, browserCanPlay)
    if (!plan) throw new ConvertError('В файле нет видеодорожки, которую можно воспроизвести.')
    const encoder = plan.copyVideo ? 'libx264' : await native.encoder()
    const stage = describePlan(plan, encoder)
    onProgress(0, stage)
    stop = native.onProgress((jobId, seconds) => {
      if (jobId === id && info.duration) onProgress(Math.min(Math.max(seconds / info.duration, 0), 1), stage)
    })
    const args = buildArgs('{{IN}}', '{{OUT}}', plan, { encoder, maxWidth: 1920 })
    const { url } = await native.convert({ id, input: path, args })
    const res = await fetch(url)
    const blob = await res.blob()
    if (blob.size === 0) throw new ConvertError('Преобразование завершилось пустым файлом.')
    return new File([blob], outputName(file.name), { type: 'video/mp4' })
  } catch (e) {
    if (signal?.aborted) throw abort()
    if (e instanceof ConvertError) throw e
    const msg = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : ''
    throw new ConvertError('Не удалось преобразовать файл' + (msg ? ': ' + msg : '.'))
  } finally {
    signal?.removeEventListener('abort', onAbort)
    stop?.()
    native.release(id)
  }
}

export async function convertForPlayback(file: File, opts: ConvertOptions): Promise<File> {
  const native = getNative()
  const path = native?.pathFor(file)
  if (native && path) return convertNative(native, file, path, opts)
  return convertInBrowser(file, opts)
}

async function convertInBrowser(file: File, { onProgress, signal }: ConvertOptions): Promise<File> {
  if (file.size > MAX_CONVERT_BYTES) throw new ConvertError('Файл больше 1 ГБ: в браузере его не преобразовать. Сделайте это программой (например, HandBrake) или ffmpeg на компьютере.')
  if (signal?.aborted) throw new DOMException('Отменено', 'AbortError')

  onProgress(0, 'Загрузка конвертера…')
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')])
    .catch(() => { throw new ConvertError('Конвертер не установлен: выполните npm install и перезапустите приложение.') })

  const ff = new FFmpeg()
  let log = ''
  let stage = 'Анализ файла…'
  ff.on('log', ({ message }) => { log += message + '\n' })
  ff.on('progress', ({ progress }) => { if (Number.isFinite(progress)) onProgress(Math.min(Math.max(progress, 0), 1), stage) })
  const onAbort = () => ff.terminate()
  signal?.addEventListener('abort', onAbort)

  const urls: string[] = []
  try {
    const base = import.meta.env.BASE_URL
    try {
      urls.push(await toBlobURL(`${base}ffmpeg/ffmpeg-core.js`, 'text/javascript'))
      urls.push(await toBlobURL(`${base}ffmpeg/ffmpeg-core.wasm`, 'application/wasm'))
    } catch { throw new ConvertError('Не найдены файлы конвертера (public/ffmpeg). Выполните npm install: он копирует их автоматически.') }
    await ff.load({ coreURL: urls[0], wasmURL: urls[1] })

    // файл подключается как есть, без копирования в память; имя заменяем на безопасное
    const ext = /\.([A-Za-z0-9]{1,5})$/.exec(file.name)?.[1].toLowerCase() ?? 'bin'
    const input = `/in/input.${ext}`
    await ff.createDir('/in')
    await ff.mount('WORKERFS' as Parameters<typeof ff.mount>[0], { files: [new File([file], `input.${ext}`)] }, '/in')

    onProgress(0, stage)
    await ff.exec(['-hide_banner', '-i', input]) // без выходного файла завершится «ошибкой» — нам нужен только журнал
    const plan = planConversion(parseStreams(log), browserCanPlay)
    if (!plan) throw new ConvertError('В файле нет видеодорожки, которую можно воспроизвести.')

    stage = describePlan(plan)
    onProgress(0, stage)
    const code = await ff.exec(buildArgs(input, '/out.mp4', plan))
    if (code !== 0) throw new ConvertError('Не удалось преобразовать файл: ' + (log.trim().split('\n').slice(-2).join(' ') || `код ${code}`))
    const data = await ff.readFile('/out.mp4')
    if (typeof data === 'string' || data.byteLength === 0) throw new ConvertError('Преобразование завершилось пустым файлом.')
    return new File([data as BlobPart], outputName(file.name), { type: 'video/mp4' })
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError')
    if (e instanceof ConvertError) throw e
    throw new ConvertError('Преобразование не удалось: возможно, не хватило памяти браузера или файл повреждён.')
  } finally {
    signal?.removeEventListener('abort', onAbort)
    ff.terminate()
    urls.forEach(u => URL.revokeObjectURL(u))
  }
}
