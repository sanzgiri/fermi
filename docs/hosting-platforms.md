# Choosing a Free Hosting Platform

A practical decision guide for **GitHub Pages, Vercel, Netlify, Render, and Fly.io**,
focused on the **free tiers** and the differences that actually matter in practice.

> TL;DR
> - **Static only** → GitHub Pages
> - **Static + hide an API key / small API** → Vercel or Netlify (free functions)
> - **Need a free managed DB** → Render (free Postgres, **1 GB, expires 30 days**)
> - **Need a free persistent disk / real VM** → Fly.io (free volume)
> - **Vercel vs Netlify** → Vercel if Next.js/JS-framework-heavy; Netlify if you want
>   framework-neutral hosting + batteries (forms/auth/plugins) + less lock-in
> - **Serverless LLM app** → Vercel/Netlify function + **Gemini 2.5 Flash** (pinned) + math-guard
>   + procedural fallback + per-IP daily cap; key stays server-side (see §16–§17)

---

## 1. The one distinction that matters most: stateless vs. stateful

The biggest dividing line is whether the platform gives you a **persistent filesystem**
and/or a **long-running process**.

| Platform          | Model                              | Persistent disk?          | Always-on process? |
| ----------------- | ---------------------------------- | ------------------------- | ------------------ |
| **GitHub Pages**  | Static files only                  | ❌                        | ❌ (no server)     |
| **Vercel**        | Static + serverless/edge functions | ❌ (ephemeral `/tmp`)     | ❌ (per request)   |
| **Netlify**       | Static + serverless/edge functions | ❌ (ephemeral `/tmp`)     | ❌ (per request)   |
| **Render**        | Long-running containers/services   | ❌ **paid instances only**  | ✅ (can be)        |
| **Fly.io**        | Long-running VMs (Firecracker)     | ✅ volumes                | ✅ (can be)        |

**If you need real disk (SQLite on disk, uploaded files, a git checkout, a cache that
survives restarts) → Render or Fly.io.** Vercel/Netlify/Pages cannot give you a durable
*filesystem* — their functions are ephemeral: each invocation may run on a fresh machine and
`/tmp` disappears. **However**, Vercel and Netlify *do* offer durable **object storage**
(Vercel Blob, Netlify Blobs) accessed via an SDK — that persists fine; it's just not a mounted
disk. See §9 ("Two kinds of storage") for the distinction.

---

## 2. General decision tree

```
Is it just HTML/CSS/JS (no server logic)?
─ YES → GitHub Pages   (or Vercel/Netlify if you want previews/redirects/forms)
─ NO ↓

Do you need a persistent filesystem or a long-lived process
(a DB on local disk, background workers, websockets held open,
 an app that must stay warm, ports/protocols other than HTTP)?
─ NO  (just request→response API calls, key kept secret) → Vercel or Netlify functions
─ YES ↓

    Want it to feel like "a real server / VM" with volumes,
    multiple regions, TCP, Docker, GPUs?
    ─ Fly.io   (VMs, volumes, global, great for stateful apps & Docker)
    ─ Render   (simplest "Heroku-like" web service + Postgres + disks + cron)
```

### Pick per scenario

- **Static site / SPA / docs** → **GitHub Pages** (free, zero config). Use **Vercel/Netlify**
  instead if you want PR preview deploys, redirects, form handling, or bundled edge functions.
- **Static site + a little backend logic** (call an LLM, hide an API key, small API) →
  **Vercel** or **Netlify** serverless functions. No disk, no server to manage.
- **App with a database or files on disk, background jobs, cron, websockets, or "must stay
  awake"** → **Render** (easiest; Postgres + disks + cron built in) or **Fly.io** (more
  control; VMs + volumes + multi-region + Docker/GPU).
- **Geographically distributed / low-latency globally / custom TCP or Docker images / GPUs**
  → **Fly.io**.
- **Least ops overhead for a normal web service + DB** → **Render**.

---

## 3. Free-tier comparison (the parts that bite)

| | **GitHub Pages** | **Vercel** (Hobby) | **Netlify** (Free) | **Render** (Free) | **Fly.io** (free allowance) |
|---|---|---|---|---|---|
| **What runs** | static only | static + serverless/edge fns | static + serverless/edge fns | web service, worker, cron, Postgres | VMs (Docker) |
| **Persistent disk** (mounted) | ❌ | ❌ (`/tmp` ephemeral) | ❌ (`/tmp` ephemeral) | ❌ **paid instances only** | ✅ small volume in allowance |
| **Persistent object storage** | — (external) | ✅ Blob (5 GB free) | ✅ Netlify Blobs | — (external) | — (external) |
| **Sleeps when idle?** | never (static) | never (static); fns cold-start | never (static); fns cold-start | ✅ spins down after 15 min (~1 min cold start) | scales to zero (configurable) |
| **Free DB** | — | — (use external) | — (use external) | ✅ Postgres (free, **1 GB, expires 30 days**) | — (run your own or external) |
| **Bandwidth** | ~100 GB/mo (soft) | ~100 GB/mo | ~100 GB/mo | limited | small allowance |
| **Compute limit** | n/a | fn execution-time + invocation caps | fn runtime + invocation caps | ~750 instance-hours/mo | limited shared-CPU hours |
| **Best free-tier use** | static sites | static + a few API/LLM calls | static + forms/functions | small always-on app needing a DB | small app needing a real disk/VM |

### "If I need disk space" on the free plans

**On the free plans, persistent disk is basically only Fly.io.**

- **Vercel / Netlify / Pages** → *no* persistent disk. `/tmp` is wiped between invocations.
  For state, attach an **external** store (all have free tiers): **Turso** (SQLite),
  **Neon**/**Supabase** (Postgres), **Upstash** (Redis), **Cloudflare R2**/**S3** (files).
- **Render free** → the *service* is free, but **persistent disks are a paid feature** (you
  cannot attach a disk to a free instance at all). The free web service has an **ephemeral**
  filesystem and **sleeps after 15 min** idle (~1 min cold start). Its free **Postgres** is the
  only built-in way to persist — but it's **1 GB, one per workspace, and expires 30 days after
  creation** (14-day grace → deleted), with **no backups**. Its free Key Value (Redis) is
  **in-memory only** (data lost on restart). See §11 for the full Render breakdown.
- **Fly.io** → the only one where a **persistent volume** fits in the free allowance, plus a
  real VM (Docker, TCP, regions). Best free option when you genuinely need files-on-disk or a
  self-hosted SQLite.

**Caveats:** trials expire/shrink (check the pricing page before committing anything
long-lived), and "free disk" ≠ durable/backed-up — even Fly volumes need your own backups and
usually pin you to one region/machine.

---

## 4. Vercel vs Netlify

They overlap ~90% (static hosting + serverless/edge functions + previews + free TLS +
~100 GB bandwidth). Choose on the differentiators:

| Dimension | **Vercel** | **Netlify** |
|---|---|---|
| **Sweet spot** | **Next.js** (they build it) — SSR/ISR/App Router "just work" | Framework-agnostic; strong for static/JAMstack + build plugins |
| **Framework fit** | Best-in-class for Next; great for Svelte/Nuxt/Astro too | Great for Astro/Hugo/Eleventy/Gatsby; Next works but not first-party |
| **Built-in extras** | Analytics, Cron, KV/Postgres/Blob storage, image opt | **Forms** (free form handling, no backend), Identity/auth, large plugin ecosystem, split testing |
| **Functions runtime** | Node + **Edge** (V8 isolates, global) | Node + **Edge** (Deno-based) |
| **Config feel** | Zero-config, opinionated, polished DX | `netlify.toml`, more knobs, very transparent |
| **Monorepo** | Excellent | Good |
| **Lock-in risk** | Higher (Next features tied to Vercel infra) | Lower (more portable) |

**Decision rule:**

```
Using Next.js (SSR/ISR/App Router)?        → Vercel (no contest)
Need built-in FORM handling / auth /
   lots of build plugins / split-testing?  → Netlify
Static site or Astro/Hugo/Vite SPA + a
   couple of API functions?                → either; pick by DX taste
Want minimal lock-in / most portable?      → Netlify
Want the slickest zero-config DX for JS
   frameworks generally?                   → Vercel
```

One-liner: **Vercel if your app is Next.js or JS-framework-heavy; Netlify if you want
framework-neutral hosting with batteries (forms/auth/plugins) and less lock-in.**

### What "DX" (developer experience) means

DX is about *your workflow*, not the UI your users see. Where Vercel tends to feel nicer:

- **Zero-config deploys** — connect the repo, it auto-detects the framework (Netlify often
  wants a `netlify.toml` for non-trivial setups).
- **Preview deployments** — every branch/PR gets its own live URL with PR comments (both do
  this; Vercel's is more polished).
- **Instant rollbacks** — one click to any prior deploy.
- **`vercel` CLI** — `vercel dev` runs frontend + functions locally like production.
- **Logs & analytics** — cleaner, more integrated out of the box.
- **Env-var management** — per-environment (prod/preview/dev) secrets with a nice UI.

Neither host makes prettier apps — they serve whatever you build. Netlify's DX is very good
too; it's just slightly less zero-config and a bit more knob-heavy (which some prefer for
control/transparency).

---

## 5. Where do "better UIs" come from?

**Not from the host.** The host serves whatever you build. UI quality comes from your
**frontend stack** — deployable to any of these platforms.

| Layer | Options | Notes |
|---|---|---|
| **Framework** | **Next.js**, **Astro**, **SvelteKit**, **Vite + React/Vue**, Remix, Nuxt | Next for SSR + Vercel synergy; Astro for content/static; SvelteKit for lean interactive |
| **Component libraries** | **shadcn/ui**, **Radix UI**, Chakra, Mantine, MUI, Ant Design, daisyUI | shadcn/ui is the current favorite for polished, customizable React UIs |
| **Styling** | **Tailwind CSS**, CSS Modules, vanilla-extract, Panda CSS | Tailwind dominates modern UI work |
| **Animation / polish** | **Framer Motion**, Auto-Animate, GSAP | Interactions/transitions |
| **Prototyping / design → code** | **v0.dev** (Vercel's AI UI generator), Figma export, Lovable, Bolt.new | v0 generates shadcn/Tailwind React from prompts |

**Highest-leverage move for nicer UIs:** **Next.js (or Vite) + Tailwind + shadcn/ui**,
optionally scaffolded with **v0.dev**. Trade-off: you give up the no-build-step simplicity of
hand-rolled HTML/CSS/JS.

---

## 6. Cold-start / startup time

Two separate questions: **is there a cold start at all**, and **how long**.

**Static content** (Pages, and the static parts of Vercel/Netlify) → **no cold start ever**
(served from CDN; first byte instant).

**Serverless functions** — cold start only on the first request after idle (or on scale-up),
then warm for a while:

| Platform / runtime | Cold-start feel | Notes |
|---|---|---|
| **Vercel Edge** / **Netlify Edge** (V8 isolates) | **~0–50 ms** (effectively none) | Runs at CDN edge; no container boot |
| **Vercel Node fn** | ~100–500 ms | Scales with bundle size + deps |
| **Netlify Node fn** | ~100–500 ms | Similar |
| **Cloudflare Workers** (for reference) | ~0–5 ms | Gold standard for cold start |
| **Render free web service** | **~30–60 s** ⚠️ | Sleeps when idle; boots a container on next hit |
| **Fly.io (scale-to-zero)** | ~0.5–3 s | Firecracker microVM boot |
| **Fly.io (min-machines ≥1)** | ~0 (always warm) | Uses some allowance to keep 1 running |

**Key implications**

- **Latency-critical tiny logic** (auth check, redirect, LLM proxy) → **Edge functions**
  (Vercel/Netlify) or **Cloudflare Workers** — near-zero cold start, global.
- **Render free's idle-sleep (~50s) is the big gotcha** — fine for a hobby dashboard you hit
  occasionally, **not** for a public endpoint where the first visitor waits ~a minute.
  Mitigate by upgrading (no sleep) or a keep-warm ping (but that burns free hours).
- **Fly scale-to-zero** gives disk + a real server *and* a tolerable ~1–3s cold start. Set
  `min_machines_running = 1` for zero cold start (uses allowance).
- **Node function cold starts scale with bundle size** — keep deps lean to stay near the low
  end.

**Rule of thumb**

```
Need effectively zero cold start + global?  → Edge functions (Vercel/Netlify) or CF Workers
OK with ~100–500ms occasionally?            → Vercel/Netlify Node functions
Need disk/VM but tolerate ~1–3s cold?       → Fly.io scale-to-zero
DB-backed app + don't mind ~50s first hit
   after idle (hobby)?                      → Render free (or pay to stop sleep)
Truly static?                               → Pages (no cold start, ever)
```

---

## 7. Default free hostnames

Automatic, no custom domain needed (all support free custom domains + auto HTTPS later):

| Platform | Default free hostname | Example |
|---|---|---|
| **GitHub Pages** | `<user>.github.io/<repo>` (or `<user>.github.io` for a user/org site) | `sanzgiri.github.io/fermi` |
| **Vercel** | `<project>.vercel.app` (+ per-deploy `<project>-<hash>.vercel.app` previews) | `fermi.vercel.app` |
| **Netlify** | `<name>.netlify.app` (subdomain renamable in settings) | `fermi.netlify.app` |
| **Render** | `<service>.onrender.com` | `fermi.onrender.com` |
| **Fly.io** | `<app>.fly.dev` | `fermi.fly.dev` |

- Vercel/Netlify let you **rename** the subdomain (if available).
- Vercel **previews** get a unique `*.vercel.app` per branch/commit; production is the clean
  `<project>.vercel.app`.
- Pages uses `user.github.io/repo` unless the repo is named `<user>.github.io` (then bare
  domain).

---

## 8. CLI deploys

**All five have CLIs.** Four support true "deploy from my terminal" (upload & ship without a
git push); Pages is git-push-driven.

| Platform | CLI | Install | Deploy command | Model |
|---|---|---|---|---|
| **Fly.io** | `flyctl` (alias `fly`) | `brew install flyctl` | `fly deploy` | ✅ direct CLI upload (`fly launch` scaffolds `fly.toml`) |
| **Vercel** | `vercel` | `npm i -g vercel` | `vercel` / `vercel --prod` | ✅ direct CLI upload (`vercel dev` for local) |
| **Netlify** | `netlify` (alias `ntl`) | `npm i -g netlify-cli` | `netlify deploy` / `--prod` | ✅ direct CLI upload (`netlify dev` for local) |
| **Render** | `render` | `brew install render` (or npm) | `render deploys create` | ⚠️ repo/Blueprint-centric; CLI triggers a deploy |
| **GitHub Pages** | `gh` (+ git) | `brew install gh` | *no deploy verb* — `git push` → Pages/Actions builds | git-push model |

### Two deploy models

1. **Git-triggered (default for most):** connect the repo once, then **`git push`** triggers
   build/deploy. Vercel, Netlify, Render, and Pages all default to this.
2. **Direct CLI upload:** the CLI uploads/builds on demand, independent of git — **Fly,
   Vercel, Netlify**. Great for CI or quick manual pushes. **Render** is most idiomatic via
   git-push or a `render.yaml` Blueprint (its CLI can *trigger* a deploy but is repo-centric).
   **Pages** has no upload CLI — `git push` is the deploy (or push a `gh-pages` branch).

### First deploy from scratch, per platform

```bash
# Fly.io
fly launch          # scaffolds fly.toml, creates app
fly deploy          # build + ship

# Vercel
npm i -g vercel
vercel              # links project, deploys a preview
vercel --prod       # promote to production

# Netlify
npm i -g netlify-cli
netlify init        # or: netlify link
netlify deploy --prod --dir=.

# Render (repo-centric)
brew install render
render login
render deploys create --service <id> --wait   # or commit render.yaml and push

# GitHub Pages (git-push model)
git push            # → Actions workflow deploys
```

---

## 9. Who has the most generous free quota?

There's no single winner — it depends on **what resource** you're measuring, because these
platforms give away *different things*. "Generous" for a static site (bandwidth) is a
different question than "generous" for compute (function time) or persistence (disk/DB).

> ⚠️ **Numbers below are approximate and change frequently.** Always confirm on the live
> pricing pages before relying on them (links at the end of this section). Providers also
> periodically tighten or loosen free tiers, and some limits are "soft" (they email you /
> throttle) vs "hard" (they cut you off).

### Summary table — free-tier quotas at a glance

*(✅ = confirmed via web search, this session · ≈ = well-established / approximate · figures as of
late 2025–2026; verify on the pricing pages.)*

| Resource | **GitHub Pages** | **Vercel** (Hobby) | **Netlify** (Free) | **Render** (Free) | **Fly.io** (free allowance) |
|---|---|---|---|---|---|
| **Bandwidth / mo** | ≈100 GB (soft) | ✅ 100 GB | ✅ 100 GB | ≈ limited (~100 GB) | ≈ small allowance |
| **Build minutes / mo** | n/a (Actions build) | ≈ generous (metered as compute) | ✅ 300 min | build on deploy | build locally / remote |
| **Serverless compute** | — (none) | ✅ ~4 hr CPU/mo, ~1M invocations | ✅ 125K invocations/mo | n/a (long-running instead) | n/a (VM instead) |
| **Always-on hours / mo** | — (static, always up) | — (functions only) | — (functions only) | ✅ **750 instance-hrs** (**sleeps after 15 min idle**) | ≈ shared-CPU machine hrs (scale-to-zero) |
| **RAM (compute)** | n/a | per-function (~1–2 GB) | per-function (~1 GB) | ✅ **512 MB / 0.1 CPU** (free instance) | ≈ 256 MB shared-CPU VM |
| **Persistent disk** (mounted volume) | ❌ | ❌ (`/tmp` only) | ❌ (`/tmp` only) | ❌ **paid instances only** | ✅ ≈ small **volume** (~3 GB) included |
| **Persistent object storage** (S3-like, via SDK) | — (use external) | ✅ **Blob: 5 GB free** | ✅ **Netlify Blobs** (free tier) | ❌ none built-in (use external) | — (use external) |
| **Free database** | — | — (external) | — (external) | ✅ Postgres **1 GB, expires 30 days**, 1/workspace, no backups | — (self-host / external) |
| **Cold start** | none (CDN) | ~100–500 ms fn / ~0 edge | ~100–500 ms fn / ~0 edge | **~1 min** (idle spin-up) | ~0.5–3 s (scale-to-zero) |
| **Custom domain + HTTPS** | ✅ free | ✅ free | ✅ free | ✅ free | ✅ free |
| **Commercial use on free?** | ✅ yes | ❌ **non-commercial only** | ✅ yes | ✅ yes | ✅ yes |
| **Repo/site size note** | ≈ 1 GB repo, 10 min build | — | — | — | image size limits |

> **Notable gotchas from the table:** Vercel Hobby is **non-commercial only** (a real
> constraint if you monetize); Netlify moved to a **credit-based** free model (300 credits/mo,
> ~20 credits/GB bandwidth, deploys cost credits, **forms free**); **Render free has NO
> persistent disk (paid only) and NO object store** — its only "persistence" is a 1 GB Postgres
> that **expires 30 days after creation**, then is deleted after a 14-day grace period; Fly.io
> is the only one with a **free persistent volume**.

### ⚠️ Two kinds of "storage" — don't confuse them

The biggest trap in comparing these platforms is conflating **disk** with **object storage**:

| Kind | What it is | How you use it | Who has it free |
|---|---|---|---|
| **Persistent filesystem / disk** | A mounted block device the process reads/writes directly | `fs.writeFile('/data/x')`, SQLite file, local cache | **Fly.io** (volume); Render (paid) |
| **Persistent object storage** | An external durable store accessed via SDK/API, files addressed by key/URL | `put()` / `get()`, upload blobs, serve by URL | **Vercel Blob (5 GB)**, **Netlify Blobs**, external **S3 / R2 / Supabase** |

**So "does Vercel have free persistent storage?" → Yes, via Vercel Blob (5 GB on Hobby)** — it's
durable object storage, *not* a mounted filesystem. Use it for uploads, generated artifacts,
images, or even a periodically-snapshotted SQLite file. What Vercel/Netlify still **lack** is a
live mounted **disk** (`/tmp` is ephemeral); for that you need **Fly.io** (a real volume) or
Render (paid disk). For most apps, object storage is the correct choice anyway — you rarely want
state pinned to one ephemeral function instance.

**Vercel Blob free (Hobby) at a glance:** 5 GB storage, 100 GB data transfer, 100K simple +
10K advanced operations/mo, up to 100 stores. Overage isn't billed — instead access is
**blocked until the 30-day window resets**. (Source: Vercel Blob pricing docs, updated 2026-06.)

### By resource — who's most generous

| Resource you care about | Most generous (free) | Rough figures & notes |
|---|---|---|
| **Static bandwidth / hosting** | **GitHub Pages** (for pure static) | ~100 GB/mo soft limit, unlimited-ish for small sites, no build-minute pressure. Vercel/Netlify also ~100 GB/mo but count build minutes & function usage against you. |
| **Serverless compute (function time)** | **Netlify** & **Vercel** (comparable) | Both give a monthly pool of function invocations + compute-seconds; enough for hobby/side-project API glue. Vercel meters by "compute"; Netlify by invocations + runtime. |
| **Always-on process hours** | **Render** | ~750 instance-hours/mo = one service running 24/7 — but it **sleeps when idle**. |
| **Persistent disk (volume)** | **Fly.io** | Small persistent **volume** included in the free allowance — the only one giving real free disk. |
| **Free managed database** | **Render** (Postgres) | Free Postgres instance, but **expires after a trial window** and is small. (External: Neon/Supabase/Turso free tiers are often more durable.) |
| **Global edge / near-zero cold start** | **Vercel** / **Netlify** edge (or Cloudflare) | Edge functions run at CDN POPs; generous enough for lightweight logic. |
| **VM/compute flexibility (Docker, TCP, regions)** | **Fly.io** | Free allowance of shared-CPU machine time + a volume; most "real server" freedom. |

### Overall verdict

- **Pure static site** → **GitHub Pages** is effectively the most generous (no build-minute
  or function metering, just serve files).
- **Static + a bit of backend (API/LLM proxy, forms)** → **Vercel** and **Netlify** are the
  most generous *and* the best fit; they're close to each other, so pick on DX/features
  (see §4), not quota.
- **Need a free always-on server or a bundled DB** → **Render** is the most generous on
  *hours* and gives a free Postgres — accept the idle-sleep (~50s cold start) and the DB
  trial-expiry.
- **Need free persistent disk / a real VM** → **Fly.io** is the only genuinely generous
  option (free volume + machine hours).

**One-liner:** *No universal winner.* For **static** → GitHub Pages; for **static + light
API** → Vercel/Netlify (tie); for **always-on + DB** → Render; for **disk/VM** → Fly.io.

### Watch-outs when comparing free tiers

- **Build minutes** count on Vercel/Netlify (a heavy build can exhaust them even if traffic
  is tiny) — GitHub Pages/Fly don't pressure you this way for simple sites.
- **Idle-sleep** on Render free means "generous hours" ≠ "always responsive."
- **Trial expiry**: Render's free Postgres and some Fly allowances are time-boxed.
- **Soft vs hard caps**: bandwidth overages are often soft (warning) on static hosts but can
  hard-stop functions.
- **External free tiers often beat bundled ones** for persistence: **Neon**/**Supabase**
  (Postgres), **Turso** (SQLite), **Upstash** (Redis), **Cloudflare R2** (object storage) —
  pair any of these with a static/serverless host instead of relying on the host's own DB.

### Verify current numbers

- Vercel limits: <https://vercel.com/docs/limits>
- Netlify usage & billing: <https://docs.netlify.com/manage/accounts-and-billing/billing/usage-and-billing-metrics/>
- Render pricing: <https://render.com/pricing>
- Fly.io pricing: <https://fly.io/docs/about/pricing/>
- GitHub Pages limits: <https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits>

---

## 10. Quick reference cheat-sheet

| Need | Best free choice |
|---|---|
| Pure static | GitHub Pages |
| Static + previews / forms / redirects | Netlify or Vercel |
| Static + hide an API key / small API | Vercel or Netlify functions |
| **Persistent disk (mounted volume, free)** | **Fly.io** (or external object store from any host) |
| **Persistent object storage (free)** | **Vercel Blob (5 GB)** / **Netlify Blobs** / external S3/R2/Supabase |
| **Free managed DB** | **Render** (free Postgres; expires after trial window) |
| DB + cron + web service, minimal ops | Render |
| VMs, volumes, multi-region, Docker, GPU, TCP | Fly.io |
| Must stay always-on cheaply | Fly.io (or Render paid) |
| Near-zero cold start + global | Edge functions (Vercel/Netlify) or Cloudflare Workers |
| Next.js app | Vercel |
| Framework-neutral + batteries + low lock-in | Netlify |
| **Serverless LLM app (key hidden, great UX)** | **Vercel/Netlify fn + Gemini 2.5 Flash + math-guard + fallback** |
| Consistent LLM output (avoid run-to-run drift) | Pin a model (Gemini/Groq direct); avoid OpenRouter `:free` in prod |
| Monetize on the free tier | Netlify (no non-commercial clause); Vercel Hobby is non-commercial |

---

*Notes:* Free-tier limits and trial windows change frequently — always confirm current terms
on each platform's pricing page before committing anything long-lived. "Free disk" is not a
substitute for backups.

---

## 11. Render free, in detail (verified from Render docs)

Render is the odd one out on storage — worth spelling out because it's easy to assume
"long-running server = has disk." It doesn't, on the free tier. (Verified from
`render.com/docs/free` and `render.com/docs/disks`, this session.)

| Render Free | Reality |
|---|---|
| **Web service** | 512 MB RAM / 0.1 CPU; **750 instance-hours/mo** per workspace (no rollover) |
| **Idle behavior** | **Spins down after 15 min** of no traffic; **~1 min** cold start (loading page shown) |
| **Filesystem** | **Ephemeral** — uploads / local SQLite are **lost on every redeploy, restart, or spin-down** |
| **Persistent disk** | ❌ **Not available on Free** — attaching an SSD volume requires a **paid** instance |
| **Object storage** | ❌ **None built-in** — use external S3/R2 |
| **Free Postgres** | 1 GB fixed · **one per workspace** · **expires 30 days after creation** (14-day grace → deleted) · **no backups** · no pooling |
| **Free Key Value** (Redis-compatible) | **In-memory only** — all data lost on restart |
| **Other caps** | Suspends free services if you exhaust instance-hours or bandwidth; may restart your service any time; can't scale past 1 instance; no shell/SSH on free |

**Takeaway:** Render Free is great for *previewing* a full-stack app or a hobby project you
don't mind losing, but it offers **no durable free storage**. For persistence, pair any host
with an external managed DB (**Neon**/**Supabase**/**Turso**) — all far more durable than
Render's 30-day free Postgres — or use **object storage** (Vercel Blob / Netlify Blobs / R2),
or use **Fly.io** for a real mounted disk. When you upgrade Render to a **paid** instance, you
can attach a persistent SSD disk with automatic **daily snapshots** (retained 7+ days), but it
disables zero-downtime deploys and can't be shared/scaled across instances.

---

## 12. Popularity & adoption (how big are these platforms?)

There's no clean apples-to-apples "user count" (companies define it differently and publish
irregularly), so this uses the best **sourced** signals: valuations, headcount, and
developer-base claims.

> **Verification status:** Vercel/Netlify figures are cited on Wikipedia to Reuters, TechCrunch,
> SiliconAngle, etc. (checked this session). "Millions of developers" claims are approximate.
> Render/Fly.io publish little — those rows are directional.

| Platform | Developer/user base (sourced) | Funding / valuation | Employees | Scale signal |
|---|---|---|---|---|
| **GitHub Pages** | Part of **GitHub (~100M+ developers)**; one of the most-used static hosts by volume | Owned by **Microsoft** | — | Ubiquitous — default for OSS project sites |
| **Vercel** | Millions of devs (maker of **Next.js**) | **$9.3B** (Series F, Sep 2025); $3.25B (May 2024) | **~550 (2025)** | Highest-valued pure-play host; AWS-backed |
| **Netlify** | **~1M+ devs by 2020** (800K cited 2020); ~4M cited more recently | **$2B** (Series D, 2021); ~$212M raised; **$33M rev (2023)** | **~244 (2023)** | Coined "Jamstack"; customers incl. Google, Nike, Peloton, Twilio |
| **Render** | Smaller, fast-growing "Heroku successor" | VC-backed (General Catalyst, Bessemer) | ~100–200 | Popular with indie devs / Heroku migrants |
| **Fly.io** | Niche but beloved by backend/infra devs | VC-backed (a16z, etc.) | small | Strong mindshare for Docker/edge/full-stack |

**Adoption ranking (rough):** GitHub Pages (by raw sites) > Vercel (best-funded app platform) >
Netlify (established #2) > Render (rising mid-size) > Fly.io (smallest, big mindshare in its
niche). For "won't disappear, huge community, lots of tutorials," **Vercel** and **GitHub
Pages** are the safest bets; **Netlify** a solid #2.

---

## 13. Free subdomain & UX: Vercel vs Netlify (head-to-head)

### Free domain (subdomain) you get

Both give a free auto-generated subdomain on deploy; **neither** gives a free *custom* domain
(bring your own; both issue free SSL for it).

| | **Vercel** | **Netlify** |
|---|---|---|
| **Free subdomain** | `your-project.vercel.app` | `your-site.netlify.app` |
| **Rename it?** | ✅ change project name / add alias (`fermi.vercel.app` if free) | ✅ "Change site name" → `fermi.netlify.app` |
| **Per-deploy preview URL** | `project-git-branch-team.vercel.app` + unique hash per deploy | `deploy-preview-42--site.netlify.app` + unique hash |
| **Branch URLs** | stable `project-git-<branch>.vercel.app` | **branch subdomains** `<branch>--site.netlify.app` |
| **Free SSL** | ✅ auto (Let's Encrypt), subdomain + custom | ✅ auto (Let's Encrypt), subdomain + custom |
| **Custom domain** | free to connect; free certs | free to connect; free certs (can also *register* domains — paid) |

**Net:** essentially identical. Both = one free renameable `*.vercel.app` / `*.netlify.app`
name, free HTTPS, unique preview URLs. Netlify's branch subdomains are a touch more
predictable; Vercel leans on git-branch + hash patterns. Neither hands you a free `.com`.

### UX quality (dashboard + deploy flow)

| Aspect | **Vercel** | **Netlify** |
|---|---|---|
| **First deploy** | Connect repo → auto-detect framework → deploy. Near-zero config, esp. Next.js | Connect repo → set build cmd/publish dir → deploy. Smooth; slightly more manual |
| **Dashboard polish** | Sleek, minimal, very fast — arguably nicest-looking | Clean, friendly, approachable; a touch busier |
| **Preview deploys** | Excellent; comments/feedback UI on previews | Excellent; Deploy Previews with annotation (they pioneered it) |
| **Rollbacks / logs** | Great logs; instant rollback | Great logs; instant rollback; locked deploys |
| **Analytics** | Built-in Web/Speed Analytics (limited free, paid to scale) | Analytics is a **paid add-on**; Lighthouse plugin free |
| **Functions DX** | Best-in-class in Next/JS world; "Fluid" concurrency | Very good; edge (Deno), background & scheduled functions |
| **Framework fit** | **Owns Next.js**; also Astro/SvelteKit/Vite | **Framework-neutral**; owns Gatsby; Astro/Hugo/Eleventy |
| **Forms / identity** | Not built-in | ✅ **Netlify Forms** (free tier) & Identity |
| **CLI** | `vercel` + `vercel dev` local emulation | `netlify` + `netlify dev` local emulation |
| **Lock-in feel** | Higher (best inside Vercel+Next world) | Lower (more portable) |

**Verdict:** **Vercel** for the most polished DX and if you lean Next.js; **Netlify** for
framework-neutrality, built-in **Forms/Identity**, branch-subdomain previews, and less lock-in.
For a **100% static app** the free subdomain/UX are a wash — tiebreakers are Forms (→ Netlify)
or future Next.js (→ Vercel).

---

## 14. Running costs (hosting vs LLM)

**Key insight:** for an LLM app, **the LLM tokens dominate the bill, not hosting.** Hosting is
often $0–$20/mo; optimize the model choice, not the host.

### Hosting cost

| Tier | GitHub Pages | Vercel | Netlify | Render | Fly.io |
|---|---|---|---|---|---|
| **Free** | $0 (static, no fns) | $0 Hobby (**non-commercial**) | $0 Free (credit-based) | $0 (sleeps, 750 hrs) | $0 (small allowance) |
| **Entry paid** | — | **$20/mo** Pro | **$19/mo** per member | **~$7/mo** per service | usage-based (~$5+) |
| **Cost trigger** | n/a | seats, bandwidth/compute over quota | credits (bandwidth/builds/fns) | always-on instance | machine-seconds |

For a bursty, low-volume LLM proxy, **all are $0** until real traffic. Cheapest always-on paid
if you outgrow free = **Render ($7)**; Vercel/Netlify stay $0 until you need Pro.

### LLM cost (the real variable) — ~1.2K tokens/problem (~800 in + ~400 out)

| Provider / model | Free tier | Cost per problem | Notes |
|---|---|---|---|
| **Google Gemini 2.5 Flash** | ✅ generous | **~$0.00018** (~5,500/$1) | Best price/quality. **Recommended.** |
| **Groq** (Llama 3.x) | ✅ free | **~$0.0001–0.0003** | Extremely fast; great free tier |
| **OpenAI gpt-4o-mini** | trial only | **~$0.00036** (~2,700/$1) | Solid, pricier than Gemini |
| **Anthropic Claude Haiku** | — | **~$0.0007** | Good, most expensive of the cheap tier |
| **Local (your Mac Studio)** | ✅ $0 marginal | **~$0** | Free, but not reachable from a cloud fn without a tunnel |

### Realistic monthly scenarios (this app)

| Scenario | Hosting | LLM | Total |
|---|---|---|---|
| Hobby / low traffic (100s/day) | $0 | $0 (Gemini/Groq free) | **$0** |
| Popular side project (10K/mo) | $0–20 | ~$2 (Gemini) | **~$2–22** |
| Real product (100K+/mo) | $19–20 + overage | ~$20–40 | **~$40–60** |
| Cost-avoidant (local model) | $0–20 | $0 | hosting only (needs tunnel) |

**Cost-control levers:** (1) use **Gemini 2.5 Flash** or **Groq** (cheap + free tier);
(2) add a **per-IP daily cap** in the function to stay inside free quotas and block runaway
bills; (3) keep the **procedural `generator.js` fallback** so outages/limits never break UX.
**Suggested cost-safe setup:** Netlify Free (or Vercel Hobby) + Gemini 2.5 Flash + per-IP daily
cap + procedural fallback → **$0** until real traffic, then single-digit dollars for a while.

---

## 15. Pro plans compared: Vercel vs Netlify

> **Verification status:** Vercel Pro figures are **from Vercel's official docs, updated
> 2026-06-17** (fetched this session). Netlify Pro figures are from earlier-session
> verification — their pricing pages are JS-rendered and wouldn't load cleanly; treat exact
> Netlify numbers as *needs re-confirmation* (structure is right).

### Price & billing model

| | **Vercel Pro** | **Netlify Pro** |
|---|---|---|
| **Base price** | **$20/mo** platform fee | **$19/mo per member** |
| **Seat included** | **1 deploying seat** in base fee | price *is* per-member (1 = $19) |
| **Extra deploying seat** | **+$20/mo each** | **+$19/mo each** |
| **Viewer / read-only seats** | ✅ **unlimited & free** | limited (fewer free collaborators) |
| **Billing model** | **credit-based**: $20 fee includes **$20 usage credit**, then on-demand | per-seat + usage add-ons; historically credit-based free tier |

### What's included (compute/bandwidth)

| | **Vercel Pro** (verified) | **Netlify Pro** (needs re-check) |
|---|---|---|
| **Bandwidth included** | **1 TB** Fast Data Transfer | ~**1 TB** (up from 100 GB free) |
| **Requests included** | **10,000,000** edge requests | higher fn-invocation quota than free |
| **Build machines** | **Turbo** (30 vCPUs, 60 GB RAM) default | faster/more concurrent than free |
| **Over quota** | bills against $20 credit, then **on-demand** (site stays up) | usage billed as overage |
| **At 100% usage** | **does NOT stop** — goes on-demand; cap via **Spend Management** (auto-pause/webhook/SMS; notify default $200) | overage billed; cap via plan controls |

### Add-ons (Vercel, verified) & policy

- Vercel add-ons: SAML SSO **$300/mo**, HIPAA BAA **$350/mo**, Advanced Deployment Protection
  **$150/mo**, Static IPs **$100/mo/project**, Speed Insights **$10/mo/project**, Web Analytics
  Plus **$10/mo**, Observability Plus **$1.20 / 1M events**.
- **Commercial use:** allowed on Pro for **both** (Hobby was the non-commercial one).

**Verdict:** price is basically a wash ($20 vs $19). Vercel's **credit-that-doubles-as-the-fee**
(+1 TB + 10M requests included) is subtly nicer for low usage, and its **unlimited free Viewer
seats** save money if you have non-deploying collaborators. Netlify Pro is straightforward
per-seat and keeps **Forms/Identity** + portability. **Choose on free-tier + DX reasons, not
the $1 Pro gap.**

---

## 16. Choosing an LLM provider (for a serverless LLM app)

For a **monetized app that needs consistent UX**, provider stability matters as much as price.

| Provider | Free tier | Stability / control | Use as |
|---|---|---|---|
| **Google Gemini 2.5 Flash** | ✅ generous | pin exact model, stable API | **Primary (recommended)** |
| **Groq** | ✅ free | pin model, fast, stable | Primary or fallback |
| **OpenAI gpt-4o-mini** | trial | stable, pricier | Alt primary |
| **OpenRouter (paid, pinned + forced provider)** | — | multi-provider resilience | Fallback layer |
| **OpenRouter `:free`** | ✅ but flaky | ⚠️ see below | Dev/experimentation only |

### ⚠️ Why OpenRouter `:free` results vary between runs

You pick the model, but **OpenRouter controls the backend provider**, so `:free` drifts:

| Variation source | What happens | Impact |
|---|---|---|
| **Provider routing** | routed to one of several backends for that model | different quantization/build → subtly different output |
| **Free-tier availability** | `:free` is rate-limited, capacity-shared | requests fail/queue/fall back — inconsistent latency/errors |
| **Model deprecation** | free models added/removed as deals change | a model you built on can **disappear** |
| **Sampling (temp > 0)** | inherent LLM nondeterminism (not OR-specific) | different phrasing each call |

**How to regain control:** force a provider (`provider.order` + `allow_fallbacks:false`), set
low `temperature` + `seed`, or just use the **paid (non-`:free`) model id** for priority and
stable routing (still fractions of a cent). **Constrain the output** (strict JSON) and run the
math-check guard so quality variance never reaches the user.

**Bottom line:** don't build the production path on OpenRouter `:free`. Use **Gemini 2.5 Flash
(pinned)** as primary, keep the **math-check guard + procedural fallback**; add OpenRouter
(pinned + paid + forced provider) only later as a resilience layer.

---

## 17. Recommended architecture for the LLM problem-generator

Goal: **serverless function calling an LLM + great UX**, key never in the browser, and no
hard dependency on any single provider.

```
Browser (existing static UI)
   │  POST /api/generate  { topic, difficulty }
   ▼
Serverless Function  (holds LLM_API_KEY as env var)
   │  call primary LLM (Gemini 2.5 Flash, temp 0.2, JSON out)
   │  ── math-check guard: does the factor chain reconstruct the answer
   │      within ~1 order of magnitude?
   │        ✓ yes → return validated problem JSON (stream to browser)
   │        ✗ no  → retry (up to N)
   ▼
Browser renders it; if the API fails or all retries fail
   → fall back to generator.js (procedural, deterministic, offline)
```

**Why this shape:** deterministic where it counts (guard + fallback), variety where you want
it (topical LLM problems), key stays server-side, provider-swappable (change one line), and a
**per-IP daily cap** keeps cost inside free quotas.

**Reuses what already exists:** the static UI, the procedural `generator.js` fallback, and the
factor-chain math guard from `gen_problem.py` / `test.js` (ported to run **server-side** before
the problem reaches the user).

### Where to host it

- **Vercel** — best LLM-streaming DX (AI SDK), env vars server-side, `fermi.vercel.app` free.
  Caveat: Hobby is **non-commercial** → upgrade to Pro ($20) when monetizing.
- **Netlify** — no non-commercial clause on free (more freedom to start monetizing), Functions +
  edge, Forms; the provider-agnostic AI SDK works here too.
- **Not GitHub Pages** — static only, can't hold a key or run server code.

**Recommended start:** framework-free (plain HTML/JS + one function) on **Vercel or Netlify** +
**Gemini 2.5 Flash** + retry + math-guard + procedural fallback + per-IP daily cap. Add Next.js
later only if you want more UI power.

---

*Notes:* Free-tier limits and trial windows change frequently — always confirm current terms
on each platform's pricing page before committing anything long-lived. "Free disk" is not a
substitute for backups. LLM prices/free limits shift too — re-verify before locking in a
provider.
