// api/_llm.js — provider adapter. Swap providers by setting LLM_PROVIDER (or editing DEFAULT).
// Reads the matching API key from env. NEVER hardcode keys here.
//
//   LLM_PROVIDER = gemini (default) | anthropic | openai | groq
//
// Each provider returns plain text (expected to be JSON per the prompt).

const DEFAULT_PROVIDER = 'gemini';

const MODELS = {
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-sonnet-4-20250514', // or 'claude-haiku-...' for cheaper
  openai: 'gpt-4o-mini',                 // or 'gpt-4o' for higher quality
  groq: 'llama-3.3-70b-versatile',
};

export async function callLLM({ system, user, temperature = 0.2, maxTokens = 800 }) {
  const provider = process.env.LLM_PROVIDER || DEFAULT_PROVIDER;
  switch (provider) {
    case 'gemini':
      return gemini({ system, user, temperature, maxTokens });
    case 'anthropic':
      return anthropic({ system, user, temperature, maxTokens });
    case 'openai':
      return openai({ system, user, temperature, maxTokens });
    case 'groq':
      return groq({ system, user, temperature, maxTokens });
    default:
      throw new Error(`Unknown LLM_PROVIDER: ${provider}`);
  }
}

function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}`);
  return v;
}

// --- Google Gemini 2.5 Flash (default, light/free) --------------------------
async function gemini({ system, user, temperature, maxTokens }) {
  const key = need('GEMINI_API_KEY');
  const model = MODELS.gemini;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    },
  };
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${await r.text()}`);
  const j = await r.json();
  return j.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
}

// --- Anthropic Claude (heavier reasoning/quality) ---------------------------
async function anthropic({ system, user, temperature, maxTokens }) {
  const key = need('ANTHROPIC_API_KEY');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODELS.anthropic,
      max_tokens: maxTokens,
      temperature,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });
  if (!r.ok) throw new Error(`Anthropic ${r.status}: ${await r.text()}`);
  const j = await r.json();
  return j.content?.[0]?.text ?? '';
}

// --- OpenAI (all-round) -----------------------------------------------------
async function openai({ system, user, temperature, maxTokens }) {
  const key = need('OPENAI_API_KEY');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODELS.openai,
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${await r.text()}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content ?? '';
}

// --- Groq (OpenAI-compatible, ultra-fast) -----------------------------------
async function groq({ system, user, temperature, maxTokens }) {
  const key = need('GROQ_API_KEY');
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODELS.groq,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!r.ok) throw new Error(`Groq ${r.status}: ${await r.text()}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content ?? '';
}
