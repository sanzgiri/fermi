// api/_ratelimit.js — simple per-IP daily cap to control cost / block abuse.
//
// NOTE: in-memory state lives only for the life of a warm function instance, so on serverless
// it is best-effort (resets on cold start / differs per instance). That's fine as a cheap
// safety brake. For a hard, shared limit across instances, back it with Upstash Redis or
// Vercel KV (see swap note below).

const buckets = new Map(); // ip -> { day: 'YYYY-MM-DD', count: n }

export function checkRateLimit(ip, dailyLimit) {
  const day = new Date().toISOString().slice(0, 10);
  const b = buckets.get(ip);
  if (!b || b.day !== day) {
    buckets.set(ip, { day, count: 1 });
    return true;
  }
  if (b.count >= dailyLimit) return false;
  b.count++;
  return true;
}

// --- Swap for a durable shared limit (Upstash Redis REST) -------------------
// export async function checkRateLimit(ip, dailyLimit) {
//   const url = process.env.UPSTASH_REDIS_REST_URL;
//   const tok = process.env.UPSTASH_REDIS_REST_TOKEN;
//   const day = new Date().toISOString().slice(0, 10);
//   const key = `rl:${ip}:${day}`;
//   const incr = await fetch(`${url}/incr/${key}`, { headers: { authorization: `Bearer ${tok}` } })
//     .then(r => r.json());
//   const n = incr.result;
//   if (n === 1) await fetch(`${url}/expire/${key}/86400`, { headers: { authorization: `Bearer ${tok}` } });
//   return n <= dailyLimit;
// }
