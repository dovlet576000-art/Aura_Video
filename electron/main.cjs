// Оболочка Electron: окно приложения + встроенный ffmpeg для преобразования видео без ограничений браузера.
const { app, BrowserWindow, protocol, net, ipcMain, session, shell } = require('electron')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

// Своя схема aura:// — AudioWorklet и ffmpeg.wasm требуют «безопасный» адрес, а file:// таким не считается.
protocol.registerSchemesAsPrivileged([
  { scheme: 'aura', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
])

// Chromium из Electron умеет H.264/AAC/MP3 сам; здесь включаем то, что выключено по умолчанию:
// HEVC (H.265) на видеокарте, управление с мультимедийных клавиш и звук без «первого клика».
app.commandLine.appendSwitch('enable-features', ['PlatformHEVCDecoderSupport', 'HardwareMediaKeyHandling', 'MediaSessionService'].join(','))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

const DIST = path.join(__dirname, '..', 'dist')
const TMP = path.join(os.tmpdir(), 'aura-video')
const isDev = !app.isPackaged && !!process.env.AURA_DEV_URL

if (!app.requestSingleInstanceLock()) app.quit()

// ---------- ffmpeg ----------
function ffmpegPath() {
  let p = require('ffmpeg-static')
  if (!p) return null
  p = p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep) // в установленной версии бинарник лежит вне архива
  return fs.existsSync(p) ? p : null
}

const run = (args, { timeout = 0 } = {}) => new Promise(resolve => {
  const bin = ffmpegPath()
  if (!bin) return resolve({ code: -1, out: '', err: 'ffmpeg не найден' })
  const child = spawn(bin, args, { windowsHide: true })
  let out = '', err = ''
  const timer = timeout ? setTimeout(() => child.kill(), timeout) : null
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { err += d })
  child.on('error', e => { if (timer) clearTimeout(timer); resolve({ code: -1, out, err: err + String(e) }) })
  child.on('close', code => { if (timer) clearTimeout(timer); resolve({ code: code ?? -1, out, err }) })
})

// Лучший кодировщик H.264: видеокарта (NVIDIA / Intel / AMD / Apple), иначе процессор. Каждый пробуем на крошечном кадре.
let encoderPromise = null
function pickEncoder() {
  encoderPromise ??= (async () => {
    const candidates = process.platform === 'darwin' ? ['h264_videotoolbox', 'libx264', 'libopenh264']
      : ['h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264', 'libopenh264']
    for (const enc of candidates) {
      const r = await run(['-hide_banner', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:d=0.2', '-c:v', enc, '-pix_fmt', 'yuv420p', '-f', 'null', '-'], { timeout: 15000 })
      if (r.code === 0) return enc
    }
    return null
  })()
  return encoderPromise
}

const jobs = new Map() // id → { child, out, cancelled }
const safeId = id => typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id)

ipcMain.handle('aura:probe', async (_e, file) => {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !fs.existsSync(file)) throw new Error('Файл не найден')
  const r = await run(['-hide_banner', '-i', file]) // без выходного файла ffmpeg завершается «ошибкой» — нам нужен только журнал
  if (r.code === -1 && !r.err.includes('Stream')) throw new Error(r.err || 'ffmpeg недоступен')
  return r.err
})

ipcMain.handle('aura:encoder', async () => {
  const enc = await pickEncoder()
  if (!enc) throw new Error('Во встроенном ffmpeg нет кодировщика H.264.')
  return enc
})

ipcMain.handle('aura:convert', async (e, { id, input, args }) => {
  if (!safeId(id) || typeof input !== 'string' || !path.isAbsolute(input) || !fs.existsSync(input)) throw new Error('Неверные параметры')
  if (!Array.isArray(args) || args.length > 80 || args.some(a => typeof a !== 'string')) throw new Error('Неверные параметры')
  const bin = ffmpegPath()
  if (!bin) throw new Error('Во встроенном ffmpeg нет файла программы. Переустановите приложение.')
  fs.mkdirSync(TMP, { recursive: true })
  const output = path.join(TMP, `${id}.mp4`)
  const full = [...args.map(a => (a === '{{IN}}' ? input : a === '{{OUT}}' ? output : a)), '-progress', 'pipe:1', '-nostats']

  return new Promise((resolve, reject) => {
    const child = spawn(bin, full, { windowsHide: true })
    const job = { child, output, cancelled: false }
    jobs.set(id, job)
    let tail = '', buf = ''
    child.stderr.on('data', d => { tail = (tail + d).slice(-2000) })
    child.stdout.on('data', d => {
      buf += d
      const lines = buf.split(/\r?\n/); buf = lines.pop() ?? ''
      for (const line of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line) // в обоих случаях значение в микросекундах
        if (m && !e.sender.isDestroyed()) e.sender.send('aura:progress', { id, seconds: Number(m[1]) / 1e6 })
      }
    })
    child.on('error', err => { jobs.delete(id); reject(new Error('Не удалось запустить ffmpeg: ' + err.message)) })
    child.on('close', code => {
      jobs.delete(id)
      if (job.cancelled) { fs.rmSync(output, { force: true }); return reject(new Error('cancelled')) }
      if (code !== 0) { fs.rmSync(output, { force: true }); return reject(new Error(tail.trim().split('\n').slice(-2).join(' ') || `ffmpeg завершился с кодом ${code}`)) }
      let size = 0
      try { size = fs.statSync(output).size } catch { /* нет файла */ }
      resolve({ url: `aura://media/${id}.mp4`, size })
    })
  })
})

ipcMain.on('aura:cancel', (_e, id) => {
  const job = safeId(id) ? jobs.get(id) : null
  if (job) { job.cancelled = true; job.child.kill() }
})
ipcMain.on('aura:release', (_e, id) => { if (safeId(id)) fs.rmSync(path.join(TMP, `${id}.mp4`), { force: true }) })

// ---------- окно ----------
let win = null
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 360, minHeight: 560,
    backgroundColor: '#091007', title: 'AURA VIDEO', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith('aura://app/') && !(isDev && url.startsWith(process.env.AURA_DEV_URL))) ev.preventDefault() })
  void win.loadURL(isDev ? process.env.AURA_DEV_URL : 'aura://app/index.html')
}

app.whenReady().then(() => {
  fs.rmSync(TMP, { recursive: true, force: true }) // остатки прошлых запусков

  protocol.handle('aura', req => {
    const url = new URL(req.url)
    if (url.host === 'media') {
      const file = path.join(TMP, path.basename(decodeURIComponent(url.pathname)))
      return net.fetch(pathToFileURL(file).toString(), { headers: req.headers })
    }
    if (url.host !== 'app') return new Response('Not found', { status: 404 })
    let rel = decodeURIComponent(url.pathname)
    if (rel === '/' || rel === '') rel = '/index.html'
    let file = path.normalize(path.join(DIST, rel))
    if (path.relative(DIST, file).startsWith('..')) return new Response('Forbidden', { status: 403 })
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
    return net.fetch(pathToFileURL(file).toString())
  })

  // Разрешения только для самого приложения: микрофон (Авто-EQ), полный экран, картинка в картинке.
  const allowed = new Set(['media', 'fullscreen', 'pictureInPicture', 'clipboard-sanitized-write'])
  const ownOrigin = u => (u || '').startsWith('aura://app/') || (isDev && (u || '').startsWith(process.env.AURA_DEV_URL))
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => cb(allowed.has(permission) && ownOrigin(details.requestingUrl)))

  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('will-quit', () => { for (const j of jobs.values()) j.child.kill(); fs.rmSync(TMP, { recursive: true, force: true }) })
