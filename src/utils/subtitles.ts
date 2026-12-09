/** Субтитры: перевод SRT в WebVTT и определение кодировки (русские .srt часто в Windows-1251). */

/** Декодирует байты файла субтитров: UTF-8/UTF-16 с BOM, иначе UTF-8, иначе Windows-1251. */
export function decodeSubtitleBytes(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2))
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, '') } catch { /* не UTF-8 */ }
  return new TextDecoder('windows-1251').decode(b)
}

/** SRT (или уже готовый VTT) → WebVTT. */
export function toVtt(text: string): string {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim()
  if (/^WEBVTT/.test(src)) return src + '\n'
  const body = src
    .replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, '$1.$2') // запятая в долях секунды → точка
    .replace(/(^|\n)(\d{1,2}:\d{2}),(\d{1,3})/g, '$1$2.$3')
    .replace(/\{\\an?\d\}/g, '') // позиционирование ASS: {\an8}
    .replace(/<\/?font[^>]*>/gi, '') // цвета шрифта не нужны
  return `WEBVTT\n\n${body}\n`
}
