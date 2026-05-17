import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { env } from 'node:process'
import { fileURLToPath } from 'node:url'
import ffmpeg from 'fluent-ffmpeg'

try {
  const { default: ffmpegStatic } = await import('ffmpeg-static')
  if (ffmpegStatic) ffmpeg.setFfmpegPath(ffmpegStatic)
} catch {
  // ffmpeg-static опційний — fluent-ffmpeg підхопить системний ffmpeg із PATH
}

const __dirname = dirname(fileURLToPath(import.meta.url))

const TTS_API_URL = env.TTS_API_URL || 'http://localhost:8091/v1/audio/speech'
const TTS_VOICE = env.TTS_VOICE || 'vivian'
const TTS_LANGUAGE = 'Ukrainian'
const MAX_CHARS_PER_REQUEST = 800

/**
 * Один запит до Qwen3-TTS: текст -> WAV buffer.
 * @param {string} text вхідний текст для синтезу мовлення
 * @returns {Promise<Buffer>} WAV-байти відповіді
 */
async function synthesizeChunk(text) {
  const res = await fetch(TTS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: text,
      voice: TTS_VOICE,
      language: TTS_LANGUAGE,
      response_format: 'wav'
    })
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`TTS помилка: ${res.status} ${err}`)
  }
  const buffer = Buffer.from(await res.arrayBuffer())
  return buffer
}

/**
 * Розбиває текст на частини по ~MAX_CHARS_PER_REQUEST (по реченнях де можливо).
 * @param {string} fullText повний текст для подальшого озвучення
 * @returns {string[]} масив фрагментів тексту
 */
function splitTextForTTS(fullText) {
  const trimmed = fullText.replaceAll(/\s+/g, ' ').trim()
  if (!trimmed) return []
  if (trimmed.length <= MAX_CHARS_PER_REQUEST) return [trimmed]

  const chunks = []
  let rest = trimmed

  while (rest.length > 0) {
    if (rest.length <= MAX_CHARS_PER_REQUEST) {
      chunks.push(rest)
      break
    }
    const piece = rest.slice(0, MAX_CHARS_PER_REQUEST)
    const lastDot = piece.lastIndexOf('.')
    const lastQ = piece.lastIndexOf('?')
    const lastE = piece.lastIndexOf('!')
    const lastBreak = Math.max(lastDot, lastQ, lastE)
    const splitAt = lastBreak > MAX_CHARS_PER_REQUEST / 2 ? lastBreak + 1 : MAX_CHARS_PER_REQUEST
    chunks.push(rest.slice(0, splitAt).trim())
    rest = rest.slice(splitAt).trim()
  }
  return chunks.filter(Boolean)
}

/**
 * Генерує TTS для всього тексту (можливо кілька запитів) і зливає в один WAV.
 * @param {string} text текст українською
 * @param {string} outputPath шлях до вихідного WAV
 * @returns {Promise<void>} promise, що виконується після запису outputPath
 */
export async function textToSpeechFile(text, outputPath) {
  const chunks = splitTextForTTS(text)
  if (chunks.length === 0) throw new Error('Немає тексту для озвучення.')

  const tempDir = join(__dirname, '..', 'tmp')
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })

  const wavPaths = []
  try {
    for (const [i, chunk] of chunks.entries()) {
      const buf = await synthesizeChunk(chunk)
      const p = join(tempDir, `part_${i}.wav`)
      fs.writeFileSync(p, buf)
      wavPaths.push(p)
    }

    if (wavPaths.length === 1) {
      fs.copyFileSync(wavPaths[0], outputPath)
      return
    }

    await mergeWavFiles(wavPaths, outputPath)
  } finally {
    for (const p of wavPaths) {
      try {
        fs.unlinkSync(p)
      } catch {
        // частковий cleanup — ігноруємо помилки видалення тимчасових файлів
      }
    }
  }
}

/**
 * Безпечно видаляє файл, ігноруючи помилки (для cleanup-шляхів).
 * @param {string} filePath шлях до файлу
 */
function safeUnlink(filePath) {
  try {
    fs.unlinkSync(filePath)
  } catch {
    // cleanup-only — помилки видалення тимчасового файлу неважливі
  }
}

/**
 * Зливає кілька WAV файлів в один (concat demuxer).
 * @param {string[]} wavPaths шляхи до вхідних WAV-файлів
 * @param {string} outputPath шлях до підсумкового WAV
 * @returns {Promise<void>} promise, що виконується після запису outputPath
 */
async function mergeWavFiles(wavPaths, outputPath) {
  const listPath = join(dirname(outputPath), 'concat_list.txt')
  const escapedQuote = String.raw`'\''`
  const listContent = wavPaths.map(p => `file '${p.replaceAll("'", escapedQuote)}'`).join('\n')
  fs.writeFileSync(listPath, listContent, 'utf8')
  const { promise, resolve, reject } = Promise.withResolvers()
  ffmpeg()
    .input(listPath)
    .inputOptions(['-f', 'concat', '-safe', '0'])
    .outputOptions(['-c', 'copy'])
    .output(outputPath)
    .on('end', () => {
      safeUnlink(listPath)
      resolve()
    })
    .on('error', err => {
      safeUnlink(listPath)
      reject(err)
    })
    .run()
  await promise
}
