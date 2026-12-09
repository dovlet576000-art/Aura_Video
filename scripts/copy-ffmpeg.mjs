// Копирует ядро ffmpeg.wasm из node_modules в public/ffmpeg, чтобы приложение работало без интернета и CDN.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules', '@ffmpeg', 'core', 'dist', 'umd')
const to = join(root, 'public', 'ffmpeg')
const files = ['ffmpeg-core.js', 'ffmpeg-core.wasm']

if (!files.every(f => existsSync(join(from, f)))) {
  console.warn('copy-ffmpeg: @ffmpeg/core не установлен — преобразование видео будет недоступно (npm install)')
  process.exit(0)
}
mkdirSync(to, { recursive: true })
for (const f of files) copyFileSync(join(from, f), join(to, f))
console.log('copy-ffmpeg: ядро ffmpeg скопировано в public/ffmpeg')
