import { getSubtitles, getVideoDetails } from 'youtube-caption-extractor'

const LANG_PRIORITY = ['uk', 'ru', 'en']

const VIDEO_ID_PATTERNS = [
  /(?:youtube\.com\/watch\?v=)([\w-]{11})/,
  /(?:youtu\.be\/)([\w-]{11})/,
  /(?:youtube\.com\/embed\/)([\w-]{11})/
]

/**
 * Витягує субтитри з YouTube відео.
 * Спочатку намагається українську, потім російську та англійську (fallback).
 * @param {string} videoId ID відео YouTube
 * @returns {Promise<{ subtitles: Array<{ start: string, dur: string, text: string }>, lang: string }>}
 *   об'єкт з масивом субтитрів і кодом мови, що знайдено
 */
export async function fetchSubtitles(videoId) {
  for (const lang of LANG_PRIORITY) {
    try {
      const subtitles = await getSubtitles({ videoID: videoId, lang })
      if (subtitles && subtitles.length > 0) {
        return { subtitles, lang }
      }
    } catch {
      continue
    }
  }
  throw new Error('Не вдалося отримати субтитри для цього відео (спробували uk, ru, en).')
}

/**
 * Отримує назву відео YouTube (для збереження в історію).
 * @param {string} videoId ID відео YouTube
 * @param {string} [lang] код мови для запиту метаданих, за замовчуванням 'en'
 * @returns {Promise<string>} назва відео або стандартна заглушка `Video <id>`
 */
export async function getVideoTitle(videoId, lang = 'en') {
  try {
    const details = await getVideoDetails({ videoID: videoId, lang })
    return (details?.title || '').trim() || `Video ${videoId}`
  } catch {
    return `Video ${videoId}`
  }
}

/**
 * Витягує video ID з URL YouTube.
 * @param {string} url посилання (youtube.com/watch?v=ID, youtu.be/ID, тощо)
 * @returns {string|null} 11-символьний YouTube video ID або null
 */
export function extractVideoId(url) {
  const trimmed = (url || '').trim()
  for (const re of VIDEO_ID_PATTERNS) {
    const m = trimmed.match(re)
    if (m) return m[1]
  }
  return null
}
