/**
 * Переклад тексту на російську через Gemini (gemini-2.5-flash-lite) у LiteLLM.
 * Використовує LITELLM_BASE_URL (за замовчуванням https://llm.7n.ai) та модель gemini/gemini-2.5-flash-lite.
 */

const BASE_URL = (process.env.LITELLM_BASE_URL || "https://llm.7n.ai").replace(/\/$/, "");
const MODEL = process.env.LITELLM_TRANSLATE_MODEL || "gemini/gemini-2.5-flash-lite";
const API_KEY = process.env.LITELLM_API_KEY || "";

/**
 * Перекладає текст на російську через LiteLLM (Gemini).
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function translateToRussian(text) {
  if (!text || !String(text).trim()) return "";
  const res = await fetch(`${BASE_URL}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(API_KEY && { Authorization: `Bearer ${API_KEY}` }),
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        {
          role: "system",
          content:
            "Translate the following text to Russian. Output only the translation, nothing else. Preserve meaning and tone.",
        },
        { role: "user", content: String(text).trim() },
      ],
      max_tokens: 4096,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Переклад (LiteLLM/Gemini) не вдався: ${res.status} ${errText}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (content == null) throw new Error("Переклад (LiteLLM): порожня відповідь");
  return String(content).trim();
}

/**
 * Перекладає масив рядків на російську (обʼєднує в один текст, один виклик Gemini).
 * @param {string[]} texts
 * @returns {Promise<string[]>}
 */
export async function translateManyToRussian(texts) {
  if (!texts.length) return [];
  const joined = texts.join(" ").replace(/\s+/g, " ").trim();
  if (!joined) return texts.map(() => "");
  const translated = await translateToRussian(joined);
  if (!translated) return texts.map(() => "");
  return [translated];
}
