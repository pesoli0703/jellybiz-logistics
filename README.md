# Jellybiz Logistics — Website

Landing page for Jellybiz Logistics & Dispatch Services (Lagos Island), built with Next.js, TypeScript, and Tailwind CSS.

## Brand assets

The official flyer is the single source of brand imagery across the site:

| File | Used for |
| --- | --- |
| `public/assets/flyer-banner.jpg` | Hero banner, contact section, flyer downloads |
| `public/assets/og-image.jpg` | Social share preview (WhatsApp, Facebook, X, LinkedIn, Telegram) — 1200×630 |
| `public/assets/logo.png` | Navbar, contact card, Instagram card, source for icons |
| `public/icon-512.png`, `icon-192.png`, `icon-maskable-512.png` | Web app / install icons |
| `public/apple-touch-icon.png`, `favicon.ico`, `favicon-32x32.png`, `favicon-16x16.png` | Browser and device icons |

All copy, phone/WhatsApp links, address, social links and the production URL live in `lib/site.ts` — update that one file to change contact details everywhere.

If the flyer artwork changes, replace `flyer-banner.jpg`, update `flyerWidth` and `flyerHeight` in `lib/site.ts` to match the image, and regenerate `og-image.jpg` at 1200×630 without cropping the artwork.

## Local setup

1. Install dependencies

   npm install

2. Run the development server

   npm run dev

3. Build for production

   npm run build

## Deployment

The site is deployed on Vercel at https://jellybiz-logistics-navy.vercel.app. Connect the repository to Vercel and deploy; `sitemap.xml`, `robots.txt` and the canonical/OG URLs already point to that domain. If a custom domain is added, update `site.url` in `lib/site.ts` plus `public/sitemap.xml` and `public/robots.txt`.

## SEO

- Title, description, canonical, Open Graph and Twitter card tags are set in `pages/index.tsx`.
- LocalBusiness (`MovingCompany`) structured data is embedded on the home page.
- `public/sitemap.xml` and `public/robots.txt` are ready for Google Search Console.

## WhatsApp links

All WhatsApp CTAs open +234 708 424 3119 via `wa.me` with URL-encoded messages, generated through `waLink()` in `lib/site.ts`.

## AI chat assistant

A floating "Jellybiz Assistant" chat button (bottom-right, every page) answers customer questions with a real LLM, collects enquiries, and hands over to WhatsApp. It is mounted once in `pages/_app.tsx` and loaded client-side only, so it adds nothing to the server-rendered HTML or the SEO-critical first paint.

### How it works

| Piece | Where | Notes |
| --- | --- | --- |
| Widget UI | `components/chat/` | Launcher, window, messages, typing indicator, inline lead form. Conversation is kept in `sessionStorage` (`jellybiz_chat_v1`) so it survives reloads but ends when the tab closes. |
| Knowledge | `lib/content.ts`, `lib/knowledge.ts` | The services, FAQs, process and contact details shown on the site are the **only** facts the assistant may state. `lib/content.ts` is shared with the page sections, so editing site copy updates the bot automatically. Anything not on the site is answered with "I'll need the team to confirm" plus a WhatsApp handoff — it never invents prices, areas or policies. |
| Chat API | `pages/api/chat.ts` → `lib/ai.ts` | Server-only route. Calls the configured provider (Gemini by default), enforces same-origin, a 10-requests/minute per-IP limit, message size caps, a honeypot field and a 25 s timeout. |
| Lead capture | `pages/api/lead.ts` → `lib/leads.ts` | Receives name / phone / email / enquiry with explicit consent, inserts into Supabase, optionally emails (Resend) and/or POSTs to a webhook. Always returns a prefilled WhatsApp link so the customer can also send the enquiry directly. |
| Structured actions | `lib/chatActions.ts` | The model appends hidden markers (`[[LEAD {...}]]`, `[[HANDOFF {...}]]`) that the server strips from the reply and turns into a saved lead or a WhatsApp handoff card. |

### Environment variables

Copy `.env.example` to `.env.local` for local work; on Vercel add them under **Project → Settings → Environment Variables**. None of these are exposed to the browser (no `NEXT_PUBLIC_` prefix).

| Variable | Required | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | yes (default `gemini`) | `gemini`, `openai`, `anthropic`, `groq`, `openrouter` or `openai-compatible`. |
| `GEMINI_API_KEY` (or `AI_API_KEY`) | **yes** | Key for the chosen provider. Gemini keys come from [Google AI Studio](https://aistudio.google.com/apikey); both the new `AQ.…` and older `AIza…` formats work (an `AQ.` key that belongs to Vertex AI express mode is detected and routed automatically). Other providers: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`. |
| `AI_MODEL` | no | Model override. Default for Gemini is `gemini-3.5-flash-lite` (free tier, fastest; `gemini-2.5-flash` is deprecated and closed to new projects). `gemini-4-hydrogen` is the higher-quality option. |
| `AI_FALLBACK_MODEL` | no | Used if the pinned Gemini model returns 404 (retired). Default `gemini-3.5-flash-lite`, then Google's rolling alias `gemini-flash-latest`. |
| `GEMINI_THINKING_LEVEL` | no | Reasoning depth for Gemini 3.x/4.x: `minimal`, `low` (default), `medium`, `high`. |
| `AI_BASE_URL` | no | Custom endpoint for proxies / self-hosted OpenAI-compatible servers. |
| `SUPABASE_URL` | for lead storage | Supabase project URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | for lead storage | A **secret** key (service-role or `sb_secret_…`). Server-only. |
| `SUPABASE_LEADS_TABLE` | no | Defaults to `jellybiz_leads`. |
| `RESEND_API_KEY`, `LEAD_NOTIFY_EMAIL`, `LEAD_FROM_EMAIL` | no | Email each lead via Resend. |
| `LEAD_WEBHOOK_URL`, `LEAD_WEBHOOK_SECRET` | no | POST each lead as JSON to Zapier / Make / Apps Script / a CRM. |
| `ALLOWED_ORIGINS` | no | Extra origins allowed to call the API (the site's own host is always allowed). |

Without an AI key the site still works: the widget shows an "assistant offline" notice with WhatsApp and "leave my details" options, and `GET /api/chat` reports `{"status":"unconfigured"}`.

### Leads table (Supabase)

Enquiries are stored in `public.jellybiz_leads` with row-level security enabled and **no policies**, so only the secret key used by the API route can read or write it (the public `anon`/`authenticated` roles have no grants). View leads in the Supabase dashboard under **Table Editor → jellybiz_leads** (newest first by `created_at`). Columns: `name`, `phone`, `email`, `service`, `pickup`, `dropoff`, `details`, `consent`, `source` (`chatbot` = captured in conversation, `chat-form` = inline form), `page`, `session_id`, `transcript` (last few messages, JSON), `status` (`new` by default — update it as you work the lead), `created_at`. No IP addresses or user agents are stored.

To recreate the table in another project, run this in the Supabase SQL editor:

```sql
create table if not exists public.jellybiz_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null default 'chatbot',
  status text not null default 'new',
  name text,
  phone text,
  email text,
  service text,
  pickup text,
  dropoff text,
  details text not null,
  consent boolean not null default false,
  page text,
  session_id text,
  transcript jsonb
);
alter table public.jellybiz_leads enable row level security;
revoke all on public.jellybiz_leads from anon, authenticated;
create index if not exists jellybiz_leads_created_at_idx on public.jellybiz_leads (created_at desc);
```

### Testing locally

```bash
cp .env.example .env.local   # add GEMINI_API_KEY (+ Supabase values)
npm run dev                  # open http://localhost:3000 and click the chat button
curl http://localhost:3000/api/chat   # {"status":"ready"} when the key is picked up
```

Changing the assistant's name, welcome message or suggested questions: `lib/chatbot.ts`. Changing what it is allowed to say: `lib/content.ts` (shared with the page) and `lib/knowledge.ts` (rules and tone).
