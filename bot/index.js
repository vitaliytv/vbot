import { Bot, InputFile, InlineKeyboard } from "grammy";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { fetchSubtitles, extractVideoId, getVideoTitle } from "./services/subtitles.js";
import { translateManyToRussian } from "./services/translate.js";
import { textToSpeechFile } from "./services/tts.js";
import { saveVideo, listVideos, getAudioPath } from "./services/storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error("Встановіть BOT_TOKEN (отримайте у @BotFather).");
  process.exit(1);
}

const bot = new Bot(BOT_TOKEN);
const tmpDir = path.join(__dirname, "tmp");

function ensureTmpDir() {
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
}

/**
 * Повний пайплайн: YouTube URL -> субтитри -> переклад на RU (якщо потрібно) -> TTS -> шлях до WAV.
 * @param {string} videoId
 * @param {(text: string) => Promise<void>} [onStatus] - оновлення статусу в чаті
 */
async function processYouTubeUrl(videoId, onStatus) {
  const noop = async () => {};
  const update = onStatus || noop;

  await update("Отримую субтитри…");
  const { subtitles, lang } = await fetchSubtitles(videoId);
  const texts = subtitles.map((s) => (s.text || "").trim()).filter(Boolean);
  if (texts.length === 0) throw new Error("Немає тексту в субтитрах.");

  let russianTexts;
  if (lang === "ru") {
    russianTexts = texts;
  } else {
    await update("Перекладаю на російську…");
    russianTexts = await translateManyToRussian(texts);
  }

  const fullText = russianTexts.join(" ").replace(/\s+/g, " ").trim();
  if (!fullText) throw new Error("Після перекладу немає тексту.");

  await update("Генерую озвучку (Qwen3-TTS)…");
  const outPath = path.join(tmpDir, `tts_${videoId}_${Date.now()}.wav`);
  await textToSpeechFile(fullText, outPath);
  return outPath;
}

bot.command("start", (ctx) => {
  ctx.reply(
    "Привіт. Надішли посилання на YouTube відео — я витягну субтитри, перекладу їх на російську (якщо потрібно) і надішлю озвучений аудіофайл російською (Qwen3-TTS). Раніше оброблені відео зберігаються; команда /list — список відео з кнопками для отримання аудіо."
  );
});

bot.command("list", async (ctx) => {
  const videos = listVideos();
  if (videos.length === 0) {
    await ctx.reply("Поки немає збережених відео. Надішли посилання на YouTube — після обробки воно зʼявиться тут.");
    return;
  }
  const maxShow = 25;
  const slice = videos.slice(0, maxShow);
  const lines = slice.map((v, i) => `${i + 1}. ${v.title}\n   ${v.youtubeUrl}`);
  const text =
    "Раніше оброблені відео (натисніть кнопку для отримання аудіо):\n\n" +
    lines.join("\n\n") +
    (videos.length > maxShow ? `\n\n… і ще ${videos.length - maxShow}` : "");
  const keyboard = new InlineKeyboard();
  slice.forEach((v, i) => {
    keyboard.text(`🎵 Аудіо ${i + 1}`, `audio:${v.videoId}`).row();
  });
  await ctx.reply(text.slice(0, 4096), { reply_markup: keyboard, parse_mode: undefined });
});

bot.on("callback_query:data", async (ctx) => {
  const data = ctx.callbackQuery.data;
  if (!data.startsWith("audio:")) return;
  const videoId = data.slice(6);
  const audioPath = getAudioPath(videoId);
  if (!audioPath) {
    await ctx.answerCallbackQuery({ text: "Аудіо не знайдено" });
    return;
  }
  await ctx.answerCallbackQuery();
  const entry = listVideos().find((v) => v.videoId === videoId);
  const title = entry?.title || "Озвучка";
  await ctx.replyWithAudio(new InputFile(audioPath, "audio.wav"), { title });
});

bot.on("message:text", async (ctx) => {
  const text = ctx.message.text.trim();
  const videoId = extractVideoId(text);

  if (!videoId) {
    await ctx.reply("Це не схоже на посилання на YouTube. Надішли посилання на відео (наприклад youtube.com/watch?v=... або youtu.be/...).");
    return;
  }

  const statusMsg = await ctx.reply("Обробляю відео…");
  const editStatus = async (text) => {
    try {
      await ctx.api.editMessageText(ctx.chat.id, statusMsg.message_id, text);
    } catch (_) {}
  };

  try {
    const outPath = await processYouTubeUrl(videoId, editStatus);
    const title = await getVideoTitle(videoId);
    saveVideo(videoId, outPath, { title });
    const audio = new InputFile(outPath, "audio.wav");
    await ctx.replyWithAudio(audio, { title: title || "Озвучка субтитрів (російською)" });
    try { fs.unlinkSync(outPath); } catch (_) {}
    try { await ctx.api.deleteMessage(ctx.chat.id, statusMsg.message_id); } catch (_) {}
  } catch (err) {
    const msg = err?.message || String(err);
    await ctx.api.editMessageText(ctx.chat.id, statusMsg.message_id, `Помилка: ${msg}`).catch(() => {});
    await ctx.reply(`Помилка: ${msg}`).catch(() => {});
  } finally {
    try {
      const dir = fs.readdirSync(tmpDir);
      for (const f of dir) {
        if (f.startsWith("tts_") && f.endsWith(".wav")) {
          const p = path.join(tmpDir, f);
          if (Date.now() - fs.statSync(p).mtimeMs > 60000) fs.unlinkSync(p);
        }
      }
    } catch (_) {}
  }
});

async function main() {
  ensureTmpDir();
  await bot.start({
    onStart: (info) => console.log("Бот запущено:", info.username),
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
