// api/generate.js — Fermi problem generator (Vercel serverless function).
// Holds GEMINI_API_KEY server-side. Asks Gemini 2.5 Flash for a Fermi problem in the app's
// schema, then GUARDS it: the factor chain must reconstruct the answer within `tolerance`
// orders of magnitude (mirrors engine.js referenceFactors/referenceProduct/ordersOff).
// Retries on failure; on exhaustion returns { fallback:true } so the client uses generator.js.

import { callLLM } from './_llm.js';
import { checkRateLimit } from './_ratelimit.js';

const MAX_RETRIES = 2;
const DAILY_LIMIT_PER_IP = 50;

const CATEGORIES = [
  'AI & Data Centers', 'Sports', 'Politics', 'Economics',
  'Everyday Life', 'Science', 'Technology', 'Environment',
];

function buildPrompt(input) {
  const category = CATEGORIES.includes(input?.category) ? input.category : 'Everyday Life';
  const difficulty = [1, 2, 3].includes(input?.difficulty) ? input.difficulty : 2;

  const system = [
    'You are a Fermi-estimation problem author.',
    'Create ONE original estimation problem grounded in real, roughly-citable anchors.',
    'Do NOT copy famous textbook problems (piano tuners, etc.).',
    'The answer MUST equal the product of the step factors.',
    'Respond with ONLY minified JSON, no prose, no code fences.',
  ].join(' ');

  const schema = {
    id: 'kebab-case-id',
    title: 'short title',
    question: 'the estimation question (one sentence)',
    unit: 'answer unit, e.g. L, kg, $, people',
    answerUnit: 'same as unit',
    category,
    difficulty,
    answer: 'NUMBER = product of step factors',
    tolerance: 1,
    givens: [{ value: 'approx', label: 'what it is', source: 'where from' }],
    hints: ['progressive hint 1', 'hint 2', 'hint 3'],
    steps: [
      { label: 'Factor A', value: 1000, unit: 'x', op: 'mul', note: 'why' },
      { label: 'Factor B', value: 2, unit: 'y', op: 'mul', note: 'why' },
      { label: 'Result', value: 2000, unit: 'unit', op: 'sub' },
    ],
  };

  const user =
    `Category: ${category}. Difficulty: ${difficulty} (1 easy … 3 hard).\n` +
    `Return a JSON object with EXACTLY these keys:\n${JSON.stringify(schema)}\n` +
    `Rules: op is "mul" (input factor), "div" (divided input), or "sub" (a subtotal/result, ` +
    `not an input). The "answer" must equal the product of all mul factors and 1/value for ` +
    `each div factor (ignore sub steps). Use realistic round anchors. Use EXACTLY 2-3 input ` +
    `factors plus one final "sub" result step. Keep it compact: max 2 givens, max 3 hints, ` +
    `each note under 12 words. Output ONLY the JSON object.`;

  return { system, user };
}

// Mirror engine.js: inputs are mul (value) and div (1/value); sub steps are ignored.
function reconstruct(steps) {
  let product = 1;
  let inputs = 0;
  for (const st of steps || []) {
    const op = st.op || 'mul';
    if (op === 'sub') continue;
    const v = Number(st.value);
    if (!isFinite(v) || v === 0) return null;
    product *= op === 'div' ? 1 / v : v;
    inputs++;
  }
  return inputs >= 1 ? product : null;
}

function ordersOff(guess, truth) {
  if (guess <= 0 || truth <= 0) return Infinity;
  return Math.abs(Math.log10(guess) - Math.log10(truth));
}

function guard(p) {
  if (!p || typeof p !== 'object') return false;
  if (!p.question || !p.unit || !Array.isArray(p.steps)) return false;
  const answer = Number(p.answer);
  if (!isFinite(answer) || answer === 0) return false;
  const product = reconstruct(p.steps);
  if (product == null) return false;
  const tol = Number(p.tolerance);
  const allow = isFinite(tol) && tol > 0 ? tol : 1; // orders of magnitude
  // The stated answer must match its own factor chain within tolerance.
  return ordersOff(product, answer) <= allow;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });

  const ip =
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress || 'unknown';
  if (!checkRateLimit(ip, DAILY_LIMIT_PER_IP)) {
    return send(res, 429, { error: 'Daily limit reached. Try again tomorrow.', fallback: true });
  }

  let input;
  try {
    input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    input = {};
  }

  const { system, user } = buildPrompt(input);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const text = await callLLM({ system, user, temperature: 0.4, maxTokens: 2048 });
      let parsed;
      try { parsed = JSON.parse(text); } catch { continue; }
      if (guard(parsed)) return send(res, 200, parsed);
    } catch (err) {
      if (attempt === MAX_RETRIES) {
        return send(res, 502, { error: 'LLM unavailable', fallback: true });
      }
    }
  }
  return send(res, 422, { error: 'Could not produce a valid problem', fallback: true });
}

function send(res, status, obj) {
  if (typeof res.status === 'function') return res.status(status).json(obj);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(obj));
}
