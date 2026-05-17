import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const STORE_FILE = path.join(DATA_DIR, "store.json");
const AUDIO_DIR = path.join(DATA_DIR, "audio");

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

function loadStore() {
  ensureDirs();
  if (!fs.existsSync(STORE_FILE)) return [];
  try {
    const raw = fs.readFileSync(STORE_FILE, "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch (_) {
    return [];
  }
}

function saveStore(entries) {
  ensureDirs();
  fs.writeFileSync(STORE_FILE, JSON.stringify(entries, null, 2), "utf8");
}

/**
 * Зберігає оброблене відео: аудіофайл + запис у store.
 * @param {string} videoId
 * @param {string} sourceAudioPath - тимчасовий шлях до WAV
 * @param {{ title?: string }} meta
 */
export function saveVideo(videoId, sourceAudioPath, meta = {}) {
  ensureDirs();
  const destPath = path.join(AUDIO_DIR, `${videoId}.wav`);
  fs.copyFileSync(sourceAudioPath, destPath);
  const entries = loadStore();
  const existing = entries.findIndex((e) => e.videoId === videoId);
  const entry = {
    videoId,
    title: meta.title || `Video ${videoId}`,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
    createdAt: existing >= 0 ? entries[existing].createdAt : new Date().toISOString(),
  };
  if (existing >= 0) entries[existing] = entry;
  else entries.unshift(entry);
  saveStore(entries);
  return destPath;
}

/**
 * Повертає список збережених відео (найновіші спочатку).
 * @returns {Array<{ videoId: string, title: string, youtubeUrl: string, createdAt: string }>}
 */
export function listVideos() {
  return loadStore();
}

/**
 * Шлях до аудіофайлу для videoId, якщо він є.
 * @param {string} videoId
 * @returns {string|null}
 */
export function getAudioPath(videoId) {
  const p = path.join(AUDIO_DIR, `${videoId}.wav`);
  return fs.existsSync(p) ? p : null;
}
