// Проверка логики преобразования видео: разбор журнала ffmpeg, выбор «копировать / перекодировать», аргументы.
import { register } from 'node:module'
register('./ts-resolve.mjs', import.meta.url)
const C = await import('../src/utils/codecs.ts')

let fails = 0
const ok = (n, c, i = '') => { console.log(c ? 'OK  ' : 'FAIL', n, i); if (!c) fails++ }

const log = `Input #0, matroska,webm, from 'input.mkv':
  Duration: 01:42:10.50, start: 0.000000, bitrate: 8123 kb/s
  Stream #0:0: Video: mjpeg (Progressive), yuvj420p, 600x900, 90k tbr (attached pic)
  Stream #0:1(eng): Video: hevc (Main 10), yuv420p10le(tv), 3840x2160, 23.98 fps
  Stream #0:2(rus): Audio: ac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)
  Stream #0:3(eng): Audio: dts (DTS-HD MA), 48000 Hz, 7.1, s32p
  Stream #0:4(rus): Subtitle: subrip`
const info = C.parseStreams(log)
ok('Журнал: первая настоящая видеодорожка (без обложки)', info.video === 'hevc', info.video)
ok('Журнал: первая звуковая дорожка', info.audio === 'ac3', info.audio)
ok('Журнал: длительность', Math.abs(info.duration - 6130.5) < 0.01, String(info.duration))
ok('Журнал без дорожек', JSON.stringify(C.parseStreams('Hello')) === JSON.stringify({ video: null, audio: null, duration: null, tenBit: false }))
ok('Журнал: 10-битный HEVC распознан', info.tenBit === true)
ok('Журнал: 8-битный H.264 — не 10 бит', C.parseStreams('Stream #0:0: Video: h264 (High), yuv420p(progressive), 1920x1080, 24 fps').tenBit === false)
ok('Журнал: H.264 Hi10P распознан', C.parseStreams('Stream #0:0: Video: h264 (High 10), yuv420p10le(progressive), 1920x1080').tenBit === true)
ok('Журнал: P010 (аппаратный 10 бит) распознан', C.parseStreams('Stream #0:0: Video: hevc (Main 10), p010le, 1920x1080').tenBit === true)

const all = () => true, none = () => false
let p = C.planConversion(info, none)
ok('Ничего не поддерживается: перекодируем и видео, и звук', p && !p.copyVideo && !p.copyAudio && p.hasAudio)
p = C.planConversion(info, m => m.startsWith('hvc1'))
ok('HEVC поддерживается, AC3 нет: видео копируем, звук в AAC', p && p.copyVideo && !p.copyAudio && p.hevcTag)
p = C.planConversion(info, all)
ok('Всё поддерживается: только упаковка в MP4', p && p.copyVideo && p.copyAudio)
ok('Нет видеодорожки → null', C.planConversion({ video: null, audio: 'aac', duration: 1 }, all) === null)
ok('Неизвестный видеокодек (mpeg4) всегда перекодируется', !C.planConversion({ video: 'mpeg4', audio: 'mp3', duration: 1 }, all).copyVideo)
ok('Vorbis в MP4 не кладём: перекодируем в AAC', !C.planConversion({ video: 'h264', audio: 'vorbis', duration: 1 }, all).copyAudio)
ok('Служебные имена (constructor) не считаются кодеком', !C.planConversion({ video: 'constructor', audio: 'toString', duration: 1 }, all).copyVideo)
ok('Видео без звука', C.planConversion({ video: 'h264', audio: null, duration: 1 }, all).hasAudio === false)

// 10-битное видео и новые кодеки
const hi10 = { video: 'h264', audio: 'aac', duration: 1, tenBit: true }
ok('H.264 Hi10P браузер не играет: всегда перекодируем', !C.planConversion(hi10, all).copyVideo)
ok('HEVC Main10: копируем только если проверен профиль Main10', C.planConversion({ ...info, audio: 'aac' }, m => m.startsWith('hvc1.2.')).copyVideo && !C.planConversion({ ...info, audio: 'aac' }, m => m === 'hvc1.1.6.L120.90').copyVideo)
ok('AV1 10 бит: копируем при поддержке', C.planConversion({ video: 'av1', audio: 'opus', duration: 1, tenBit: true }, m => m.startsWith('av01.0.05M.10')).copyVideo)
for (const v of ['prores', 'vc1', 'wmv3', 'mpeg2video', 'mpeg4', 'msmpeg4v3', 'theora', 'dnxhd', 'flv1', 'h263']) ok(`Видео ${v} → перекодируем в H.264`, !C.planConversion({ video: v, audio: 'aac', duration: 1 }, all).copyVideo)
for (const a of ['dts', 'truehd', 'mlp', 'wmav2', 'vorbis', 'pcm_s16le', 'pcm_s24le', 'alac', 'amr_nb', 'mp2']) ok(`Звук ${a} → перекодируем в AAC`, !C.planConversion({ video: 'h264', audio: a, duration: 1 }, all).copyAudio)

const a1 = C.buildArgs('/in/input.mkv', '/out.mp4', C.planConversion(info, m => m.startsWith('hvc1'))).join(' ')
ok('Аргументы: копия видео с тегом hvc1 и AAC стерео', a1.includes('-c:v copy -tag:v hvc1') && a1.includes('-c:a aac -b:a 192k -ac 2') && a1.endsWith('-sn -dn -y /out.mp4'), a1)
const a2 = C.buildArgs('/in/input.avi', '/out.mp4', C.planConversion({ video: 'mpeg4', audio: 'mp3', duration: 1 }, all)).join(' ')
ok('Аргументы: H.264, чётные размеры, не больше 1280 по ширине', a2.includes('-c:v libx264') && a2.includes("scale='trunc(min(1280,iw)/2)*2':-2,format=yuv420p") && a2.includes('-c:a copy'), a2)
ok('Аргументы: без звука — -an и без -map для звука', (() => { const a = C.buildArgs('i', 'o', C.planConversion({ video: 'h264', audio: null, duration: 1 }, all)); return a.includes('-an') && !a.includes('0:a:0') })())
ok('Имя результата', C.outputName('Фильм (2020).mkv') === 'Фильм (2020).mp4' && C.outputName('.mkv') === 'video.mp4' && C.outputName('a.b.c.avi') === 'a.b.c.mp4', C.outputName('.mkv'))
ok('Описание: перекодирование видео — долго', C.describePlan(C.planConversion(info, none)).includes('долго') && C.describePlan(C.planConversion(info, m => m.startsWith('hvc1'))).includes('AAC') && C.describePlan(C.planConversion(info, all)).includes('MP4'))
// установленная программа: свой кодировщик, 1080p, быстрый старт файла
const planRe = C.planConversion({ video: 'mpeg4', audio: 'ac3', duration: 1 }, none)
const n1 = C.buildArgs('{{IN}}', '{{OUT}}', planRe, { encoder: 'libx264', maxWidth: 1920 }).join(' ')
ok('Программа: x264 с качеством 20, до 1920 по ширине, faststart', n1.includes('-c:v libx264 -preset veryfast -crf 20') && n1.includes('min(1920,iw)') && n1.includes('-movflags +faststart') && n1.includes('{{IN}}') && n1.endsWith('{{OUT}}'), n1)
for (const [enc, flag] of [['h264_nvenc', '-cq 23'], ['h264_qsv', '-global_quality 23'], ['h264_amf', '-rc cqp'], ['h264_videotoolbox', '-q:v 60'], ['libopenh264', '-b:v 6M']]) {
  const a = C.buildArgs('{{IN}}', '{{OUT}}', planRe, { encoder: enc }).join(' ')
  ok(`Программа: кодировщик ${enc}`, a.includes(`-c:v ${enc}`) && a.includes(flag) && !a.includes('libx264'), a)
}
const nCopy = C.buildArgs('{{IN}}', '{{OUT}}', C.planConversion(info, m => m.startsWith('hvc1')), { encoder: 'libx264' }).join(' ')
ok('Программа: копирование видео не трогает кодировщик', nCopy.includes('-c:v copy -tag:v hvc1') && !nCopy.includes('libx264'), nCopy)
ok('Описание для программы: процессор / видеокарта', C.describePlan(planRe, 'libx264') === 'Перекодирование видео в H.264' && C.describePlan(planRe, 'h264_nvenc').includes('видеокарте') && !C.describePlan(planRe, 'libx264').includes('долго'))
ok('Браузерные аргументы не изменились: без faststart', !a2.includes('faststart'))
ok('Предел размера — 1 ГБ', C.MAX_CONVERT_BYTES === 1073741824)

console.log(fails ? `\nПровалено проверок: ${fails}` : '\nВсе проверки кодеков пройдены')
process.exit(fails ? 1 : 0)
