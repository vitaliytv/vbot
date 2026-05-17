# vbot — Telegram-бот: YouTube → субтитри → українською TTS

Бот на [GrammY](https://grammy.dev/) (JS). Надішли посилання на YouTube — він витягує субтитри (українською, якщо є, інакше з fallback-мов), перекладає на українську та озвучує через **Qwen3-TTS**, після чого надсилає аудіофайл у відповідь.

## Що потрібно

- **Node.js** 18+
- **Qwen3-TTS** — доступний як HTTP API (наприклад [vLLM-Omni](https://docs.vllm.ai/projects/vllm-omni/en/latest/user_guide/examples/online_serving/qwen3_tts/) на `http://localhost:8091/v1/audio/speech`, або DashScope / інший сумісний сервіс).
- **ffmpeg** — для злиття кількох аудіо-чанків в один WAV (встановити в систему або через `ffmpeg-static`).
- **LiteLLM + Gemini** — для перекладу на українську (за замовчуванням `https://llm.7n.ai`, модель `gemini/gemini-2.5-flash-lite`).

## Встановлення

```bash
npm install
```

Скопіюй `.env.example` в `.env` і заповни змінні:

```bash
cp .env.example .env
```

## Змінні середовища

| Змінна | Опис |
|--------|------|
| `BOT_TOKEN` | Токен бота від [@BotFather](https://t.me/BotFather) (обовʼязково) |
| `TTS_API_URL` | URL Qwen3-TTS, наприклад `http://localhost:8091/v1/audio/speech` |
| `TTS_VOICE` | Голос (наприклад `vivian`, `ryan`) |
| `LITELLM_BASE_URL` | URL LiteLLM (за замовчуванням `https://llm.7n.ai`) |
| `LITELLM_TRANSLATE_MODEL` | Модель для перекладу (за замовчуванням `gemini/gemini-2.5-flash-lite`) |
| `LITELLM_API_KEY` | API key для LiteLLM (опційно) |
| `DATA_DIR` | Каталог для збереження відео та аудіо (за замовчуванням `./data`) |

## Запуск

```bash
npm start
```

Або з `.env`:

```bash
export $(cat .env | xargs) && node index.js
```

## Як це працює

1. Користувач надсилає посилання на YouTube (наприклад `youtube.com/watch?v=...` або `youtu.be/...`).
2. Бот витягує субтитри: спочатку намагається мову `uk`, потім `ru`, потім `en`.
3. Якщо субтитри не українською — перекладає їх на українську через Gemini (gemini-2.5-flash-lite) у LiteLLM (https://llm.7n.ai).
4. Обʼєднаний текст озвучується через Qwen3-TTS (українською), при потребі — кількома запитами зі склеюванням WAV через ffmpeg.
5. У відповідь у Telegram надсилається один аудіофайл.
6. Раніше оброблені відео зберігаються; команда **/list** показує список відео з кнопками для отримання відповідного аудіо.

Всі модулі написані на чистому JavaScript (без TypeScript).

---

## Збереження відео та список

- Після кожної успішної обробки аудіо зберігається в каталозі `data/audio/`, метадані — у `data/store.json`.
- Команда **/list** виводить список збережених відео (назва + посилання на YouTube) і кнопки «🎵 Аудіо N». Натискання кнопки надсилає відповідний аудіофайл.
- Каталог `data/` можна змонтувати як volume у Docker, щоб історія зберігалася між перезапусками.

---

## Docker

Є **Dockerfile** для запуску бота в контейнері (Node 20 Alpine + ffmpeg).

Збірка та запуск:

```bash
docker build -t vbot .
docker run -e BOT_TOKEN=your_token \
  -e TTS_API_URL=http://host.docker.internal:8091/v1/audio/speech \
  -v vbot-data:/app/data \
  vbot
```

- **TTS_API_URL**: якщо Qwen3-TTS працює на хості, використовуй `http://host.docker.internal:8091/...` (Mac/Windows) або `http://172.17.0.1:8091/...` (Linux).
- **Volume** `-v vbot-data:/app/data` — збереження списку відео та аудіофайлів між перезапусками.
- Опційно: `-e DATA_DIR=/app/data` (у Dockerfile вже використовується `/app`, тому volume монтується в `/app/data`).
