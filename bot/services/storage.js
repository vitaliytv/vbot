import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { env } from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const DATA_DIR = env.DATA_DIR || join(__dirname, '..', 'data')
const STORE_FILE = join(DATA_DIR, 'store.json')
const AUDIO_DIR = join(DATA_DIR, 'audio')

/**
 * Створює каталоги DATA_DIR і AUDIO_DIR, якщо їх ще немає.
 */
function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true })
}

/**
 * Читає список записів зі store.json або повертає [].
 * @returns {Array<{ videoId: string, title: string, youtubeUrl: string, createdAt: string }>} масив записів
 */
function loadStore() {
  ensureDirs()
  if (!fs.existsSync(STORE_FILE)) return []
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8')
    const data = JSON.parse(raw)
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

/**
 * Зберігає масив записів у store.json.
 * @param {Array<object>} entries записи для збереження
 */
function saveStore(entries) {
  ensureDirs()
  fs.writeFileSync(STORE_FILE, JSON.stringify(entries, null, 2), 'utf8')
}

/**
 * Зберігає оброблене відео: аудіофайл + запис у store.
 * @param {string} videoId YouTube video id
 * @param {string} sourceAudioPath тимчасовий шлях до WAV
 * @param {{ title?: string }} meta мета-дані запису (наприклад, назва відео)
 * @returns {string} шлях до збереженого аудіофайлу
 */
export function saveVideo(videoId, sourceAudioPath, meta = {}) {
  ensureDirs()
  const destPath = join(AUDIO_DIR, `${videoId}.wav`)
  fs.copyFileSync(sourceAudioPath, destPath)
  const entries = loadStore()
  const existing = entries.findIndex(e => e.videoId === videoId)
  const entry = {
    videoId,
    title: meta.title || `Video ${videoId}`,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
    createdAt: existing === -1 ? new Date().toISOString() : entries[existing].createdAt
  }
  if (existing === -1) {
    entries.unshift(entry)
  } else {
    entries[existing] = entry
  }
  saveStore(entries)
  return destPath
}

/**
 * Повертає список збережених відео (найновіші спочатку).
 * @returns {Array<{ videoId: string, title: string, youtubeUrl: string, createdAt: string }>} масив записів
 */
export function listVideos() {
  return loadStore()
}

/**
 * Шлях до аудіофайлу для videoId, якщо він є.
 * @param {string} videoId YouTube video id
 * @returns {string|null} шлях до WAV або null, якщо файлу немає
 */
export function getAudioPath(videoId) {
  const p = join(AUDIO_DIR, `${videoId}.wav`)
  return fs.existsSync(p) ? p : null
}
