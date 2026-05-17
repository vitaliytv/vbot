/**
 * Переклад тексту на українську через Gemini (gemini-2.5-flash-lite) у LiteLLM.
 * Використовує LITELLM_BASE_URL (за замовчуванням https://llm.7n.ai) та модель gemini/gemini-2.5-flash-lite.
 */

import { env } from 'node:process'

const BASE_URL = (env.LITELLM_BASE_URL || 'https://llm.7n.ai').replace(/\/$/, '')
const MODEL = env.LITELLM_TRANSLATE_MODEL || 'gemini/gemini-2.5-flash-lite'
const API_KEY = env.LITELLM_API_KEY || ''

/**
 * Перекладає текст на українську через LiteLLM (Gemini).
 * @param {string} text вихідний текст
 * @returns {Promise<string>} переклад українською
 */
async function translateToUkrainian(text) {
  if (!text || !String(text).trim()) return ''
  const res = await fetch(`${BASE_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(API_KEY && { Authorization: `Bearer ${API_KEY}` })
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        {
          role: 'system',
          content:
            'Translate the following text to Ukrainian. Output only the translation, nothing else. Preserve meaning and tone.'
        },
        { role: 'user', content: String(text).trim() }
      ],
      max_tokens: 4096
    })
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`Переклад (LiteLLM/Gemini) не вдався: ${res.status} ${errText}`)
  }
  const data = await res.json()
  const content = data?.choices?.[0]?.message?.content
  if (content === null || content === undefined) throw new Error('Переклад (LiteLLM): порожня відповідь')
  return String(content).trim()
}

/**
 * Перекладає масив рядків на українську (обʼєднує в один текст, один виклик Gemini).
 * @param {string[]} texts масив рядків для перекладу
 * @returns {Promise<string[]>} масив з перекладами (за поточної логіки — один обʼєднаний переклад)
 */
export async function translateManyToUkrainian(texts) {
  if (!texts.length) return []
  const joined = texts.join(' ').replaceAll(/\s+/g, ' ').trim()
  if (!joined) return texts.map(() => '')
  const translated = await translateToUkrainian(joined)
  if (!translated) return texts.map(() => '')
  return [translated]
}
