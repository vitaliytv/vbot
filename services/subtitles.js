import { getSubtitles, getVideoDetails } from "youtube-caption-extractor";

const LANG_PRIORITY = ["ru", "en"];

/**
 * Витягує субтитри з YouTube відео.
 * Спочатку намагається російську, потім англійську (як "оригінал" / fallback).
 * @param {string} videoId - ID відео YouTube
 * @returns {{ subtitles: Array<{ start: string, dur: string, text: string }>, lang: string }}
 */
export async function fetchSubtitles(videoId) {
  for (const lang of LANG_PRIORITY) {
    try {
      const subtitles = await getSubtitles({ videoID: videoId, lang });
      if (subtitles && subtitles.length > 0) {
        return { subtitles, lang };
      }
    } catch (_) {
      continue;
    }
  }
  throw new Error("Не вдалося отримати субтитри для цього відео (спробували ru, en).");
}

/**
 * Отримує назву відео YouTube (для збереження в історію).
 * @param {string} videoId
 * @param {string} [lang='en']
 * @returns {Promise<string>}
 */
export async function getVideoTitle(videoId, lang = "en") {
  try {
    const details = await getVideoDetails({ videoID: videoId, lang });
    return (details?.title || "").trim() || `Video ${videoId}`;
  } catch (_) {
    return `Video ${videoId}`;
  }
}

/**
 * Витягує video ID з URL YouTube.
 * @param {string} url - Посилання (youtube.com/watch?v=ID, youtu.be/ID, тощо)
 * @returns {string|null}
 */
export function extractVideoId(url) {
  const trimmed = (url || "").trim();
  const patterns = [
    /(?:youtube\.com\/watch\?v=)([a-zA-Z0-9_-]{11})/,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m) return m[1];
  }
  return null;
}
