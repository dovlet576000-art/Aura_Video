// Проверка чистой логики видео: тип файла, сопоставление субтитров, SRT → WebVTT, кодировки.
import { register } from 'node:module'
register('./ts-resolve.mjs', import.meta.url)
const { isVideoFile, matchSubtitles, isSubtitle } = await import('../src/utils/mediaFiles.ts')
const { toVtt, decodeSubtitleBytes } = await import('../src/utils/subtitles.ts')

let fails = 0
const ok = (n, c, i = '') => { console.log(c ? 'OK  ' : 'FAIL', n, i); if (!c) fails++ }
const f = (name, type = '') => ({ name, type })

// тип файла
ok('mp4 → видео', isVideoFile(f('a.mp4', 'video/mp4')))
ok('mkv без mime → видео', isVideoFile(f('a.MKV')))
for (const e of ['ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'vob', 'wmv', 'asf', 'flv', 'f4v', '3gp', '3g2', 'divx', 'avi']) ok(`.${e} без mime → видео`, isVideoFile(f('Film.' + e)))
ok('Субтитры и текст — не видео', !isVideoFile(f('a.srt')) && !isVideoFile(f('a.txt')) && !isVideoFile(f('tsx')))
ok('mp3 — не видео', !isVideoFile(f('a.mp3', 'audio/mpeg')))
ok('txt — не видео', !isVideoFile(f('a.txt', 'text/plain')))
ok('srt — субтитры', isSubtitle(f('a.SRT')) && !isSubtitle(f('a.mp4')))

// сопоставление субтитров
const v1 = f('Film.mkv'), v2 = f('Other.mp4')
let m = matchSubtitles([v1, v2], [f('Other.ru.srt'), f('Film.srt')])
ok('по имени', m.get(v1)?.name === 'Film.srt' && m.get(v2)?.name === 'Other.ru.srt')
m = matchSubtitles([v1], [f('whatever.srt')])
ok('одно видео + одни субтитры — пара', m.get(v1)?.name === 'whatever.srt')
m = matchSubtitles([v1, v2], [f('whatever.srt')])
ok('неоднозначно — не привязываем', m.size === 0)

// SRT → VTT
const srt = '﻿1\r\n00:00:01,500 --> 00:00:03,000\r\n{\\an8}Привет, <font color="red">мир</font>\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,250\r\nДа\r\n'
const vtt = toVtt(srt)
ok('заголовок WEBVTT', vtt.startsWith('WEBVTT\n\n'))
ok('запятая → точка', vtt.includes('00:00:01.500 --> 00:00:03.000') && !vtt.includes(','  + '500'))
ok('ASS-теги и font убраны', !vtt.includes('{\\an8}') && !vtt.includes('<font') && vtt.includes('Привет, мир'))
ok('запятая в тексте сохранена', vtt.includes('Привет, '))
ok('VTT не трогаем', toVtt('WEBVTT\n\n00:00.000 --> 00:01.000\nA').startsWith('WEBVTT\n\n00:00.000'))

// кодировки
const utf8 = new TextEncoder().encode('Привет').buffer
ok('UTF-8', decodeSubtitleBytes(utf8) === 'Привет')
const cp1251 = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]).buffer // «Привет» в Windows-1251
ok('Windows-1251', decodeSubtitleBytes(cp1251) === 'Привет', decodeSubtitleBytes(cp1251))
const u16 = new Uint8Array([0xff, 0xfe, 0x1f, 0x04, 0x40, 0x04]).buffer // «Пр»
ok('UTF-16 LE с BOM', decodeSubtitleBytes(u16) === 'Пр')

// цветокоррекция картинки
const L = await import('../src/utils/videoLook.ts')
ok('Оригинал → фильтр none', L.lookToFilter(L.LOOK_ORIGINAL) === 'none')
ok('Фильм (по умолчанию) → brightness/contrast/saturate', L.lookToFilter(L.LOOK_DEFAULT) === 'brightness(104%) contrast(110%) saturate(122%)', L.lookToFilter(L.LOOK_DEFAULT))
ok('Мусор в настройках → значения по умолчанию', L.sameLook(L.sanitizeLook('x'), L.LOOK_DEFAULT) && L.sameLook(L.sanitizeLook({ brightness: 'a', contrast: NaN }), L.LOOK_DEFAULT))
const clampd = L.sanitizeLook({ brightness: 999, contrast: -5, saturation: 500 })
ok('Значения ограничиваются диапазоном', clampd.brightness === 150 && clampd.contrast === 70 && clampd.saturation === 200, JSON.stringify(clampd))
ok('Все пресеты в допустимых пределах', L.LOOK_PRESETS.every(p => L.sameLook(L.sanitizeLook(p.look), p.look)))

if (fails) { console.error(`\n${fails} проверок не прошло`); process.exit(1) }
console.log('\nВсе проверки видео пройдены')
