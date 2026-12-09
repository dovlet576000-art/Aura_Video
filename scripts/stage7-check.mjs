// Автопроверка этапа 7 без браузера: избранное и плейлисты, АЧХ эквалайзера, LUFS, спектрограмма.
// Запуск: npm run check:stage7 (Node >= 22.6)
import { register } from 'node:module'
register('./ts-resolve.mjs', import.meta.url)
let failed = 0
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${info}`); if (!ok) failed++ }
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps

// ---------------- Избранное и плейлисты ----------------
const K = await import('../src/utils/collections.ts')
check('Избранное: переключение добавляет и убирает', (() => { const a = K.toggleFavorite([], 'a'); const b = K.toggleFavorite(a, 'b'); const c = K.toggleFavorite(b, 'a'); return a.join() === 'a' && b.join() === 'a,b' && c.join() === 'b' })())
check('Избранное: исходный массив не меняется', (() => { const src = ['a']; K.toggleFavorite(src, 'b'); return src.length === 1 })())
check('Избранное: из настроек берутся только корректные уникальные id', K.sanitizeFavorites(['a', 'a', 5, '', null, 'b c', 'ok-1', { x: 1 }]).join() === 'a,ok-1' && K.sanitizeFavorites('мусор').length === 0)

let list = []
let r = K.addPlaylist(list, '  Вечер   дома ', 'p1')
check('Плейлист: имя очищается от лишних пробелов', r.error === null && r.list[0].name === 'Вечер дома' && r.list[0].trackIds.length === 0)
list = r.list
check('Плейлист: пустое имя — ошибка', K.addPlaylist(list, '   ', 'p2').error !== null && K.addPlaylist(list, 5, 'p2').error !== null)
check('Плейлист: имя занято (без учёта регистра) — ошибка', K.addPlaylist(list, 'ВЕЧЕР ДОМА', 'p2').error !== null)
check('Плейлист: имя обрезается до лимита', K.cleanPlaylistName('x'.repeat(100)).length === K.MAX_PLAYLIST_NAME)
check('Плейлисты: лимит количества', (() => { let l = []; for (let i = 0; i < K.MAX_PLAYLISTS; i++) l = K.addPlaylist(l, 'p' + i, 'id' + i).list; return l.length === K.MAX_PLAYLISTS && K.addPlaylist(l, 'ещё', 'idx').error !== null })())
list = K.addToPlaylist(list, 'p1', 'a'); list = K.addToPlaylist(list, 'p1', 'b'); list = K.addToPlaylist(list, 'p1', 'c')
check('Плейлист: треки добавляются в конец, повторы игнорируются', K.addToPlaylist(list, 'p1', 'a')[0].trackIds.join() === 'a,b,c')
check('Плейлист: лимит длины', (() => { let l = K.addPlaylist([], 'Большой', 'p').list; for (let i = 0; i < K.MAX_PLAYLIST_TRACKS + 20; i++) l = K.addToPlaylist(l, 'p', 't' + i); return l[0].trackIds.length === K.MAX_PLAYLIST_TRACKS })())
check('Порядок: вниз', K.moveInPlaylist(list, 'p1', 'a', 1)[0].trackIds.join() === 'b,a,c')
check('Порядок: вверх', K.moveInPlaylist(list, 'p1', 'c', -1)[0].trackIds.join() === 'a,c,b')
check('Порядок: за границы не выходит', K.moveInPlaylist(list, 'p1', 'a', -1)[0].trackIds.join() === 'a,b,c' && K.moveInPlaylist(list, 'p1', 'c', 1)[0].trackIds.join() === 'a,b,c')
check('Порядок: записи, которых нет в библиотеке, перешагиваются', K.moveInPlaylist(list, 'p1', 'a', 1, id => id !== 'b')[0].trackIds.join() === 'c,b,a')
check('Удаление из плейлиста', K.removeFromPlaylist(list, 'p1', 'b')[0].trackIds.join() === 'a,c')
check('Переименование: занятое имя — ошибка, своё имя можно', (() => { const two = K.addPlaylist(list, 'Утро', 'p2').list; return K.renamePlaylist(two, 'p2', 'вечер дома').error !== null && K.renamePlaylist(two, 'p1', 'ВЕЧЕР ДОМА').error === null && K.renamePlaylist(two, 'p2', 'Новое').list[1].name === 'Новое' })())
check('Удаление плейлиста', K.deletePlaylist(list, 'p1').length === 0)
check('Удаление трека из библиотеки чистит избранное и плейлисты', (() => { const f = K.forgetTrack(['a', 'x'], list, 'a'); return f.favorites.join() === 'x' && f.playlists[0].trackIds.join() === 'b,c' })())
const bad = K.sanitizePlaylists([{ id: 'p1', name: 'Один', trackIds: ['a', 'a', 7, 'b'] }, { id: 'p1', name: 'Другой', trackIds: [] }, { id: 'p2', name: 'один', trackIds: [] }, { id: '', name: 'Пустой id' }, { id: 'p3', name: '   ' }, 5, null, { id: 'p4', name: 'Ок', trackIds: 'не массив' }])
check('Плейлисты из настроек: мусор, повторы id и имён отбрасываются', bad.length === 2 && bad[0].trackIds.join() === 'a,b' && bad[1].id === 'p4' && bad[1].trackIds.length === 0, JSON.stringify(bad))
check('Плейлисты из настроек: не массив → пусто', K.sanitizePlaylists({}).length === 0 && K.sanitizePlaylists(null).length === 0)
const tr = ['a', 'b', 'c'].map(id => ({ id, status: 'ready' }))
check('Очередь плейлиста: порядок плейлиста, несуществующие пропускаются', K.resolveQueue(['c', 'zzz', 'a'], tr).map(t => t.id).join() === 'c,a')
check('Порядок воспроизведения: без очереди — вся библиотека', K.orderForPlayback(['a', 'b', 'c'], null).join() === 'a,b,c')
check('Порядок воспроизведения: очередь в своём порядке, только готовые треки', K.orderForPlayback(['a', 'c'], ['c', 'b', 'a']).join() === 'c,a')
const { pickNext } = await import('../src/utils/playOrder.ts')
const qOrder = K.orderForPlayback(['a', 'b', 'c', 'd'], ['c', 'a'])
check('Очередь: «следующий» идёт по очереди, а не по библиотеке', pickNext({ ids: qOrder, current: 'c', shuffle: false, repeat: 'none', played: new Set(['c']), random: Math.random }, true) === 'a')
check('Очередь: после последнего — стоп (повтор выкл) или круг (повтор все)', pickNext({ ids: qOrder, current: 'a', shuffle: false, repeat: 'none', played: new Set(), random: Math.random }, true) === null && pickNext({ ids: qOrder, current: 'a', shuffle: false, repeat: 'all', played: new Set(), random: Math.random }, true) === 'c')

// сохранение в настройках
const store = new Map()
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
globalThis.window = { addEventListener() {} }; globalThis.document = { addEventListener() {} }
const S = await import('../src/utils/storage.ts')
check('Настройки: по умолчанию избранного и плейлистов нет', S.loadSettings().favorites.length === 0 && S.loadSettings().playlists.length === 0)
store.set('aura-settings', JSON.stringify({ favorites: ['a', 'b', 3], playlists: [{ id: 'p1', name: 'Тест', trackIds: ['a'] }, 'мусор'] }))
const ls = S.loadSettings()
check('Настройки: избранное и плейлисты читаются и проверяются', ls.favorites.join() === 'a,b' && ls.playlists.length === 1 && ls.playlists[0].trackIds.join() === 'a')
store.set('aura-settings', '{"favorites":"x","playlists":{"a":1}}')
check('Настройки: битые поля заменяются пустыми', S.loadSettings().favorites.length === 0 && S.loadSettings().playlists.length === 0)

// ---------------- АЧХ эквалайзера ----------------
const E = await import('../src/audio/eqResponse.ts')
const P = await import('../src/audio/params.ts')
const Lf = await import('../src/audio/lufs.ts')
const flat = P.EQ_BANDS.map(() => 0)
const probe = [20, 100, 1000, 8000, 20000]
check('АЧХ: все полосы 0 дБ — прямая линия', Array.from(E.eqResponseDb(flat, probe)).every(v => Math.abs(v) < 1e-4))
const one = P.EQ_BANDS.map((_, i) => (P.EQ_BANDS[i] === 1250 ? 6 : 0))
const at = E.eqResponseDb(one, [1250, 20, 20000, 625])
check('АЧХ: на центре полосы усиление равно значению ползунка', near(at[0], 6, 0.02), at[0].toFixed(3))
check('АЧХ: далеко от полосы кривая возвращается к 0 дБ', Math.abs(at[1]) < 0.2 && Math.abs(at[2]) < 0.2, `${at[1].toFixed(3)} / ${at[2].toFixed(3)}`)
check('АЧХ: на октаву ниже центра усиление между 0 и максимумом', at[3] > 0.3 && at[3] < 5, at[3].toFixed(2))
check('АЧХ: срез зеркален усилению', near(E.eqResponseDb(P.EQ_BANDS.map(f => (f === 1250 ? -6 : 0)), [1250])[0], -6, 0.02))
const mix = P.EQ_BANDS.map((_, i) => [3, -4, 5, 0, 2, -6, 7, 1, -2, 4, 0, -3, 6][i])
const fsx = 48000
function toneGainDb(f) { // гоним синус через тот же каскад по отсчётам и сравниваем с формулой
  const chain = P.EQ_BANDS.map((bf, i) => { const c = E.peakingCoeffs(bf, mix[i], E.EQ_Q, fsx); return new Lf.Biquad({ b: [c.b0, c.b1, c.b2], a: [1, c.a1, c.a2] }) })
  let e = 0, n = 0
  for (let i = 0; i < fsx * 2; i++) { let y = Math.sin((2 * Math.PI * f * i) / fsx); for (const b of chain) y = b.process(y); if (i > fsx) { e += y * y; n++ } }
  return 10 * Math.log10((e / n) / 0.5)
}
const freqsT = [90, 300, 1250, 2500, 6000, 11000]
const formula = E.eqResponseDb(mix, freqsT, fsx)
check('АЧХ: формула совпадает с прогоном синуса через фильтры (до 0.05 дБ)', freqsT.every((f, i) => Math.abs(toneGainDb(f) - formula[i]) < 0.05), freqsT.map((f, i) => (toneGainDb(f) - formula[i]).toFixed(3)).join(' '))
check('АЧХ: ряд частот логарифмический, концы — 20 Гц и 20 кГц', (() => { const g = E.logFreqs(5); return near(g[0], 20) && near(g[4], 20000, 1e-6) && near(g[2], Math.sqrt(20 * 20000), 1e-6) })())

const D = await import('../src/components/visualizer/drawers.ts')
check('График АЧХ: масштаб ±12 дБ, при сложении полос шире шагами по 6 дБ', D.respRange([3, -5]) === 12 && D.respRange([13]) === 18 && D.respRange([-25]) === 30 && D.respRange([200]) === 36)
check('График АЧХ: координата ↔ дБ обратимы', [-12, -3.5, 0, 6, 12].every(db => near(D.respYToDb(D.respGainY(db, 12, 200), 12, 200), db, 1e-9)))
check('График АЧХ: 0 дБ посередине, плюс выше, минус ниже', near(D.respGainY(0, 12, 200), (D.RESP.padT + 200 - D.RESP.padB) / 2, 1e-9) && D.respGainY(6, 12, 200) < D.respGainY(0, 12, 200) && D.respGainY(-6, 12, 200) > D.respGainY(0, 12, 200))
check('График АЧХ: частоты слева направо по логарифму', D.respBandX(100, 600) < D.respBandX(1000, 600) && near(D.respBandX(20, 600), D.RESP.padL, 1e-9) && near(D.respBandX(20000, 600), 600 - D.RESP.padR, 1e-9))

// ---------------- LUFS ----------------
const c48 = Lf.kWeightingCoeffs(48000)
const canon = { sb: [1.53512485958697, -2.69169618940638, 1.19839281085285], sa: [-1.69065929318241, 0.73248077421585], ha: [-1.99004745483398, 0.99007225036621] }
check('LUFS: коэффициенты K-взвешивания для 48 кГц совпадают с каноническими (стандарт BS.1770)', c48.shelf.b.every((v, i) => near(v, canon.sb[i], 1e-6)) && near(c48.shelf.a[1], canon.sa[0], 1e-6) && near(c48.shelf.a[2], canon.sa[1], 1e-6) && near(c48.highpass.a[1], canon.ha[0], 1e-6) && near(c48.highpass.a[2], canon.ha[1], 1e-6) && c48.highpass.b.join() === '1,-2,1')
check('LUFS: для 44.1 кГц фильтры устойчивы (полюса внутри круга)', ['shelf', 'highpass'].every(k => { const a = Lf.kWeightingCoeffs(44100)[k].a; return Math.abs(a[2]) < 1 && Math.abs(a[1]) < 1 + a[2] }))
const fsL = 48000
const sine = (f, amp, sec, rate = fsL) => Float32Array.from({ length: Math.round(rate * sec) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / rate))
const kfilt = (x, rate = fsL) => { const k = new Lf.KWeighting(rate); return Float32Array.from(x, v => k.process(v)) }
const meterFor = (l, r, rate = fsL) => { const m = new Lf.LufsMeter(rate); m.push(kfilt(l, rate), kfilt(r, rate)); return m }
const s20 = sine(997, 0.1, 10)
let rd = meterFor(s20, s20).reading()
check('LUFS: синус 997 Гц, −20 дБFS в обоих каналах → −20.0 LUFS (калибровка стандарта)', near(rd.integrated, -20, 0.05) && near(rd.momentary, -20, 0.05) && near(rd.shortTerm, -20, 0.05), `${rd.momentary.toFixed(2)} / ${rd.shortTerm.toFixed(2)} / ${rd.integrated.toFixed(2)}`)
rd = meterFor(s20, new Float32Array(s20.length)).reading()
check('LUFS: тот же синус в одном канале на 3 дБ тише (−23.0 LUFS)', near(rd.integrated, -23.01, 0.05), rd.integrated.toFixed(2))
check('LUFS: удвоение амплитуды = +6 дБ', near(meterFor(sine(997, 0.2, 5), sine(997, 0.2, 5)).reading().integrated - meterFor(sine(997, 0.1, 5), sine(997, 0.1, 5)).reading().integrated, 6.02, 0.05))
check('LUFS: частотное взвешивание — 10 кГц громче, 50 Гц тише, чем 997 Гц при равной амплитуде', (() => { const v = f => meterFor(sine(f, 0.1, 5), sine(f, 0.1, 5)).reading().integrated; return v(10000) > -17.2 && v(10000) < -16.2 && v(50) < -24 && v(50) > -25.5 })())
check('LUFS: 44.1 кГц даёт тот же результат', near(meterFor(sine(997, 0.1, 6, 44100), sine(997, 0.1, 6, 44100), 44100).reading().integrated, -20, 0.06))
const odd = new Lf.LufsMeter(fsL); const kl = kfilt(s20), kr = kfilt(s20)
for (let i = 0; i < kl.length;) { const n = Math.min(kl.length - i, 777 + (i % 1531)); odd.push(kl.subarray(i, i + n), kr.subarray(i, i + n)); i += n }
check('LUFS: результат не зависит от размера порций данных', near(odd.reading().integrated, meterFor(s20, s20).reading().integrated, 1e-6) && near(odd.reading().momentary, meterFor(s20, s20).reading().momentary, 1e-6))
rd = new Lf.LufsMeter(fsL).reading()
check('LUFS: пока данных нет — −∞', rd.momentary === -Infinity && rd.shortTerm === -Infinity && rd.integrated === -Infinity && rd.history.length === 0)
check('LUFS: текст табло', Lf.formatLufs(-14.04) === '−14.0' && Lf.formatLufs(-Infinity) === '−∞' && Lf.formatLufs(-0.04) === '−0.0')
const quiet = new Float32Array(fsL * 10)
rd = meterFor(Float32Array.from([...s20, ...quiet]), Float32Array.from([...s20, ...quiet])).reading()
// блоки на стыке музыки и тишины по стандарту учитываются (они выше −70 LUFS), поэтому допуск 0.15 дБ
check('LUFS: тишина после музыки — momentary −∞, интегральная не «проседает»', rd.momentary === -Infinity && near(rd.integrated, -20, 0.15), `${rd.momentary} / ${rd.integrated.toFixed(2)}`)
const s40 = sine(997, 0.01, 10)
rd = meterFor(Float32Array.from([...s20, ...s40]), Float32Array.from([...s20, ...s40])).reading()
check('LUFS: очень тихий фрагмент отсекается относительным гейтом (−10 LU)', near(rd.integrated, -20, 0.1) && near(rd.momentary, -40, 0.1), `${rd.integrated.toFixed(2)} / ${rd.momentary.toFixed(2)}`)
const s26 = sine(997, 0.05, 10)
rd = meterFor(Float32Array.from([...s20, ...s26]), Float32Array.from([...s20, ...s26])).reading()
check('LUFS: фрагмент на 6 LU тише гейтом не отсекается: интегральная посередине', rd.integrated < -20.5 && rd.integrated > -25, rd.integrated.toFixed(2))
rd = meterFor(Float32Array.from([...sine(997, 0.1, 4), ...sine(997, 0.0125, 4)]), Float32Array.from([...sine(997, 0.1, 4), ...sine(997, 0.0125, 4)])).reading()
check('LUFS: short-term (3 с) отражает последние секунды, а не весь трек', near(rd.shortTerm, -38.06, 0.1) && rd.integrated > -21, `${rd.shortTerm.toFixed(2)} / ${rd.integrated.toFixed(2)}`)
const mr = meterFor(s20, s20); mr.reset()
check('LUFS: сброс очищает всё', (() => { const x = mr.reading(); return x.integrated === -Infinity && x.momentary === -Infinity && x.history.length === 0 })())
check('LUFS: история — до 600 значений (минута), самое новое в конце', (() => { const x = meterFor(sine(997, 0.1, 80), sine(997, 0.1, 80)).reading(); return x.history.length === 600 && near(x.history[599], -20, 0.05) })())
const loudHot = meterFor(sine(997, 0.9, 6), sine(997, 0.9, 6)).reading().integrated
check('LUFS: почти полная шкала (−0.9 дБFS) ≈ −0.9 LUFS', near(loudHot, 20 * Math.log10(0.9), 0.05), loudHot.toFixed(2))

// ---------------- Спектрограмма (на модели холста) ----------------
function fakeCtx(w, h) {
  const calls = { draw: 0, put: [], shift: null }
  const ctx = { canvas: {}, globalCompositeOperation: 'source-over', createImageData: (cw, ch) => ({ width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) }),
    drawImage(_c, x) { calls.draw++; calls.shift = x }, putImageData(img, x) { calls.put.push({ img, x }) }, calls }
  return ctx
}
const binHz = 48000 / 2048
const sil = new Float32Array(1024).fill(-Infinity)
const loud = Float32Array.from({ length: 1024 }, (_, i) => (Math.abs(i * binHz - 1000) < binHz ? -20 : -100))
const st = D.newSpectrogramState()
let cx = fakeCtx(400, 200)
D.drawSpectrogram(cx, 400, 200, loud, binHz, 1000, st); D.drawSpectrogram(cx, 400, 200, loud, binHz, 1100, st)
check('Спектрограмма: за 0.1 с картинка сдвигается на ≈7 px и справа дорисовывается столбец той же ширины', cx.calls.draw === 1 && cx.calls.shift === -7 && cx.calls.put.length === 1 && cx.calls.put[0].img.width === 7 && cx.calls.put[0].x === 393, JSON.stringify({ d: cx.calls.draw, s: cx.calls.shift, w: cx.calls.put[0]?.img.width, x: cx.calls.put[0]?.x }))
const col = cx.calls.put[0].img
const brightness = y => col.data[y * col.width * 4] + col.data[y * col.width * 4 + 1] + col.data[y * col.width * 4 + 2]
const yWant = Math.round(199 - (Math.log(1000 / 30) / Math.log(18000 / 30)) * 200)
let best = 0, bestY = -1; for (let y = 0; y < 200; y++) if (brightness(y) > best) { best = brightness(y); bestY = y }
check('Спектрограмма: яркая точка на строке своей частоты (1 кГц)', Math.abs(bestY - yWant) <= 3, `строка ${bestY}, ожидалась ≈${yWant}`)
check('Спектрограмма: тихие частоты темнее громких', brightness(bestY) > brightness(20) + 100 && brightness(150) < brightness(bestY))
cx = fakeCtx(400, 200); const st2 = D.newSpectrogramState()
D.drawSpectrogram(cx, 400, 200, sil, binHz, 1000, st2); D.drawSpectrogram(cx, 400, 200, sil, binHz, 1500, st2); D.drawSpectrogram(cx, 400, 200, null, binHz, 2000, st2)
check('Спектрограмма: на тишине и без данных картинка стоит на месте', cx.calls.draw === 0 && cx.calls.put.length === 0)
cx = fakeCtx(400, 200); const st3 = D.newSpectrogramState()
D.drawSpectrogram(cx, 400, 200, loud, binHz, 1000, st3); D.drawSpectrogram(cx, 400, 200, loud, binHz, 1005, st3)
check('Спектрограмма: за кадр короче пикселя ничего не рисуется, остаток копится', cx.calls.draw === 0)
cx = fakeCtx(400, 200); const st4 = D.newSpectrogramState()
D.drawSpectrogram(cx, 400, 200, loud, binHz, 1000, st4); D.drawSpectrogram(cx, 400, 200, loud, binHz, 6000, st4)
check('Спектрограмма: после долгой паузы сдвиг ограничен (не больше 0.1 с)', cx.calls.shift >= -8)

console.log(failed === 0 ? '\nвсе проверки этапа 7 пройдены' : `\nпровалено: ${failed}`)
process.exit(failed === 0 ? 0 : 1)
