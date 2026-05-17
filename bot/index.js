import { checkEnv, env } from '@nitra/check-env'
import { Bot, InputFile, InlineKeyboard } from 'grammy'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { fetchSubtitles, extractVideoId, getVideoTitle } from './services/subtitles.js'
import { translateManyToUkrainian } from './services/translate.js'
import { textToSpeechFile } from './services/tts.js'
import { saveVideo, listVideos, getAudioPath } from './services/storage.js'

checkEnv(['BOT_TOKEN'])

const __dirname = dirname(fileURLToPath(import.meta.url))

const bot = new Bot(env.BOT_TOKEN)
const tmpDir = join(__dirname, 'tmp')

/**
 * Створює тимчасовий каталог, якщо його ще немає.
 */
function ensureTmpDir() {
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })
}

/**
 * Викликає onStatus, якщо обробник переданий, інакше тихо повертає виконаний promise.
 * @param {((text: string) => Promise<void>) | undefined} onStatus опційна функція оновлення статусу
 * @param {string} text повідомлення
 * @returns {Promise<void>} результат виклику onStatus або виконаний promise
 */
async function reportStatus(onStatus, text) {
  if (onStatus) await onStatus(text)
}

/**
 * Повний конвеєр: YouTube URL -> субтитри -> переклад на UK (якщо потрібно) -> TTS -> шлях до WAV.
 * @param {string} videoId YouTube video id
 * @param {(text: string) => Promise<void>} [onStatus] функція для оновлення статусу в чаті
 * @returns {Promise<string>} шлях до згенерованого WAV
 */
async function processYouTubeUrl(videoId, onStatus) {
  await reportStatus(onStatus, 'Отримую субтитри…')
  const { subtitles, lang } = await fetchSubtitles(videoId)
  const texts = subtitles.map(s => (s.text || '').trim()).filter(Boolean)
  if (texts.length === 0) throw new Error('Немає тексту в субтитрах.')

  let ukrainianTexts
  if (lang === 'uk') {
    ukrainianTexts = texts
  } else {
    await reportStatus(onStatus, 'Перекладаю на українську…')
    ukrainianTexts = await translateManyToUkrainian(texts)
  }

  const fullText = ukrainianTexts.join(' ').replaceAll(/\s+/g, ' ').trim()
  if (!fullText) throw new Error('Після перекладу немає тексту.')

  await reportStatus(onStatus, 'Генерую озвучку (Qwen3-TTS)…')
  const outPath = join(tmpDir, `tts_${videoId}_${Date.now()}.wav`)
  await textToSpeechFile(fullText, outPath)
  return outPath
}

/**
 * Безпечно видаляє файл — помилки cleanup ігноруються.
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
 * Прибирає старі tts_*.wav з тимчасового каталогу (старші за maxAgeMs).
 * @param {number} maxAgeMs вік у мілісекундах
 */
function cleanupOldTtsFiles(maxAgeMs) {
  try {
    const dir = fs.readdirSync(tmpDir)
    for (const f of dir) {
      if (!f.startsWith('tts_') || !f.endsWith('.wav')) continue
      const p = join(tmpDir, f)
      if (Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) safeUnlink(p)
    }
  } catch {
    // якщо tmpDir недоступний — пропускаємо cleanup, він спрацює наступного разу
  }
}

bot.command('start', ctx => {
  ctx.reply(
    'Привіт. Надішли посилання на YouTube відео — я витягну субтитри, перекладу їх на українську (якщо потрібно) і надішлю озвучений аудіофайл українською (Qwen3-TTS). Раніше оброблені відео зберігаються; команда /list — список відео з кнопками для отримання аудіо.'
  )
})

bot.command('list', async ctx => {
  const videos = listVideos()
  if (videos.length === 0) {
    await ctx.reply('Поки немає збережених відео. Надішли посилання на YouTube — після обробки воно зʼявиться тут.')
    return
  }
  const maxShow = 25
  const slice = videos.slice(0, maxShow)
  const lines = slice.map((v, i) => `${i + 1}. ${v.title}\n   ${v.youtubeUrl}`)
  const text =
    'Раніше оброблені відео (натисніть кнопку для отримання аудіо):\n\n' +
    lines.join('\n\n') +
    (videos.length > maxShow ? `\n\n… і ще ${videos.length - maxShow}` : '')
  const keyboard = new InlineKeyboard()
  for (const [i, v] of slice.entries()) {
    keyboard.text(`🎵 Аудіо ${i + 1}`, `audio:${v.videoId}`).row()
  }
  await ctx.reply(text.slice(0, 4096), { reply_markup: keyboard, parse_mode: undefined })
})

bot.on('callback_query:data', async ctx => {
  const data = ctx.callbackQuery.data
  if (!data.startsWith('audio:')) return
  const videoId = data.slice(6)
  const audioPath = getAudioPath(videoId)
  if (!audioPath) {
    await ctx.answerCallbackQuery({ text: 'Аудіо не знайдено' })
    return
  }
  await ctx.answerCallbackQuery()
  const entry = listVideos().find(v => v.videoId === videoId)
  const title = entry?.title || 'Озвучка'
  await ctx.replyWithAudio(new InputFile(audioPath, 'audio.wav'), { title })
})

/**
 * Безпечно намагається оновити текст статусного повідомлення.
 * @param {import('grammy').Context} ctx grammy-контекст
 * @param {number} messageId id повідомлення, яке редагуємо
 * @param {string} text новий текст
 */
async function tryEditStatus(ctx, messageId, text) {
  try {
    await ctx.api.editMessageText(ctx.chat.id, messageId, text)
  } catch {
    // редагування може падати (повідомлення видалене, rate-limit) — статус не критичний
  }
}

/**
 * Безпечно видаляє повідомлення статусу (best-effort).
 * @param {import('grammy').Context} ctx grammy-контекст
 * @param {number} messageId id повідомлення
 */
async function tryDeleteMessage(ctx, messageId) {
  try {
    await ctx.api.deleteMessage(ctx.chat.id, messageId)
  } catch {
    // повідомлення вже могло бути видалене — ігноруємо
  }
}

bot.on('message:text', async ctx => {
  const text = ctx.message.text.trim()
  const videoId = extractVideoId(text)

  if (!videoId) {
    await ctx.reply(
      'Це не схоже на посилання на YouTube. Надішли посилання на відео (наприклад youtube.com/watch?v=... або youtu.be/...).'
    )
    return
  }

  const statusMsg = await ctx.reply('Обробляю відео…')
  const editStatus = newText => tryEditStatus(ctx, statusMsg.message_id, newText)

  try {
    const outPath = await processYouTubeUrl(videoId, editStatus)
    const title = await getVideoTitle(videoId)
    saveVideo(videoId, outPath, { title })
    const audio = new InputFile(outPath, 'audio.wav')
    await ctx.replyWithAudio(audio, { title: title || 'Озвучка субтитрів (українською)' })
    safeUnlink(outPath)
    await tryDeleteMessage(ctx, statusMsg.message_id)
  } catch (error) {
    const msg = error?.message || String(error)
    await tryEditStatus(ctx, statusMsg.message_id, `Помилка: ${msg}`)
    await ctx.reply(`Помилка: ${msg}`).catch(error => {
      console.error('Не вдалося надіслати повідомлення про помилку:', error)
    })
  } finally {
    cleanupOldTtsFiles(60_000)
  }
})

/**
 * Точка входу — піднімає бота.
 * @returns {Promise<void>} promise, що виконується при коректному завершенні bot.start
 */
async function main() {
  ensureTmpDir()
  await bot.start({
    onStart: info => console.log('Бот запущено:', info.username)
  })
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
