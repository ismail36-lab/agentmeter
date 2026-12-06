# Meterix

**LLM Telemetry, Token Metering & Cost Guardrails** (`https://meterix.dev`)

Meterix provides real-time token tracking, prompt caching cost analytics, per-key budget caps, multi-call session rollups, and Slack/Discord/email alerting for OpenAI, Anthropic, and Google Gemini workloads.

---

## Local Development Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   Fill in the required values in `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_APP_URL` (`http://localhost:3000` locally)

   Optional integrations (Resend emails, Upstash Redis rate limiting, Lemon Squeezy billing, `CRON_SECRET`) are documented in `.env.example`.

3. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run lint` | Run ESLint (`next lint`) |
| `npm test` | Run unit & characterization test suite |
| `npx tsc --noEmit` | Run TypeScript type-check |

---

## SDK Packages

- **TypeScript / Node.js SDK:** [`packages/sdk-ts`](packages/sdk-ts) (`meterix` on npm)
- **Python SDK:** [`packages/sdk-py`](packages/sdk-py) (`meterix` on PyPI)
