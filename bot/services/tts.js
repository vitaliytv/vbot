import fs from 'fs'
import { env } from 'node:process'
import path from 'path'
import { fileURLToPath } from 'url'
import ffmpeg from 'fluent-ffmpeg'

try {
  const { default: ffmpegStatic } = await import('ffmpeg-static')
  if (ffmpegStatic) ffmpeg.setFfmpegPath(ffmpegStatic)
} catch (_) {}

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const TTS_API_URL = env.TTS_API_URL || 'http://localhost:8091/v1/audio/speech'
const TTS_VOICE = env.TTS_VOICE || 'vivian'
const TTS_LANGUAGE = 'Russian'
const MAX_CHARS_PER_REQUEST = 800

/**
 * Один запит до Qwen3-TTS: текст -> WAV buffer.
 * @param {string} text
 * @returns {Promise<Buffer>}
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
 */
function splitTextForTTS(fullText) {
  const trimmed = fullText.replace(/\s+/g, ' ').trim()
  if (!trimmed) return []
  if (trimmed.length <= MAX_CHARS_PER_REQUEST) return [trimmed]

  const chunks = []
  let rest = trimmed
  const sentenceEnd = /[.!?]\s+/g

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
 * @param {string} text - текст російською
 * @param {string} outputPath - шлях до вихідного WAV
 */
export async function textToSpeechFile(text, outputPath) {
  const chunks = splitTextForTTS(text)
  if (chunks.length === 0) throw new Error('Немає тексту для озвучення.')

  const tempDir = path.join(__dirname, '..', 'tmp')
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })

  const wavPaths = []
  try {
    for (let i = 0; i < chunks.length; i++) {
      const buf = await synthesizeChunk(chunks[i])
      const p = path.join(tempDir, `part_${i}.wav`)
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
      } catch (_) {}
    }
  }
}

/**
 * Зливає кілька WAV файлів в один (concat demuxer).
 * @param {string[]} wavPaths
 * @param {string} outputPath
 */
function mergeWavFiles(wavPaths, outputPath) {
  const listPath = path.join(path.dirname(outputPath), 'concat_list.txt')
  const listContent = wavPaths.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  fs.writeFileSync(listPath, listContent, 'utf8')
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(listPath)
      .inputOptions(['-f', 'concat', '-safe', '0'])
      .outputOptions(['-c', 'copy'])
      .output(outputPath)
      .on('end', () => {
        try {
          fs.unlinkSync(listPath)
        } catch (_) {}
        resolve()
      })
      .on('error', err => {
        try {
          fs.unlinkSync(listPath)
        } catch (_) {}
        reject(err)
      })
      .run()
  })
}
