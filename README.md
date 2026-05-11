# Hiring Command Center

A self-hosted hiring pipeline dashboard. Replaces a sprawl of Typeform / Calendly / Slack / Gmail / Notion with a single Next.js app that:

- **Ingests applications** from Typeform and JotForm (per-role forms _or_ a single unified form routed by position answer)
- **Auto-categorizes** each applicant's referral source ("Where did you hear about this job?") with Claude into per-creator buckets so you can see which channels are driving talent
- **Auto-scores** every application (0–10) with Claude and writes a pre-interview briefing
- **Auto-grades** interview transcripts (chemistry / commitment / coachable / ego / intellect) when paired with Grain
- **Books interviews** via Calendly webhooks and flips candidate stages as they progress
- **Sends emails** through Resend — interview invites, rejections, bench-list notifications, ad-hoc replies drafted by Claude — and parses inbound replies back into the candidate's note thread
- **Pushes to Slack**: new applications, candidate-starred, inbound replies all post to one channel
- **Keyboard-shortcut review flow** for watching Loom intro videos and approving / benching / rejecting without leaving the modal

---

## What you get

| Page | What it does |
|------|--------------|
| `/inbox` | Every candidate, filterable, sortable. Sources donut chart at the top shows where applicants came from. Click any row → side drawer with full profile + actions. Keyboard shortcuts (A approve, B bench, D bad-fit) work while watching the candidate's Loom. |
| `/pipeline` | Kanban view of all stages. Drag candidates between stages. Each card shows Loom thumbnail + AI score. |
| `/action` | Single feed of what needs you right now — emails awaiting reply, interviews waiting on a decision, unreviewed applicants, stale candidates. |
| `/roles` | Define the roles you're hiring for (urgency, hire-by date, KB / interview framework links, test-project email). |

---

## Stack

- **Next.js 15** App Router on **Vercel** (Node.js runtime; cron via Vercel Cron)
- **Supabase** for Postgres + auth
- **Anthropic Claude** (Haiku for cheap classification, Sonnet for scoring, Opus for interview grading + reply drafting)
- **Resend** for outbound _and_ inbound email (parses replies via webhook → API fetch)
- **Slack** Web API for notifications + thread-driven replies
- **Typeform / JotForm** for applications; **Calendly** for bookings; **Grain** (optional) for interview transcripts

---

## Setup

You need accounts (most have free tiers): **Vercel**, **Supabase**, **Anthropic**, **Resend**, **Typeform** or **JotForm**, **Calendly**, **Slack**.

### 1. Clone + install

```bash
git clone https://github.com/YOUR_USER/hiring-command-center.git
cd hiring-command-center
npm install
```

### 2. Configure environment

```bash
cp .env.example .env.local
```

Open `.env.local` and fill in real values. The file is heavily commented — each variable explains where to get it.

**Minimum to run locally:**
- `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`
- `ANTHROPIC_API_KEY`
- `RESEND_API_KEY` + `EMAIL_FROM`

Everything else can be added incrementally.

### 3. Set up the database

In your Supabase project's SQL Editor, run every migration in [`supabase/migrations/`](supabase/migrations/) in order (`0001` → `0007`). They're idempotent — safe to re-run.

Or via the Supabase CLI:

```bash
supabase link --project-ref <your-ref>
supabase db push
```

### 4. Seed at least one role

The dashboard needs at least one row in `roles` before applications can be routed. Either visit `/roles` once deployed and click **Add role**, or insert via SQL:

```sql
INSERT INTO roles (title, slug, priority, is_active, urgency, target_headcount)
VALUES ('Closer', 'closer', 1, true, 'normal', 1);
```

### 5. Wire your application forms

**Typeform (recommended):**
- Create your application form
- Add a webhook in Typeform pointing at `https://your-domain.com/api/ingest/typeform`
- Get a Personal Access Token from https://admin.typeform.com/account → paste into `TYPEFORM_TOKEN`
- If you use a single unified form (recommended once you have 3+ roles), set its ID in `TYPEFORM_UNIFIED_ID` — the dashboard routes by the answer to "What position are you applying for?"
- Otherwise create a per-role form and link it under `/roles → edit role → Typeform ID`

**JotForm (alternative):**
- Get an API key from https://www.jotform.com/myaccount/api → `JOTFORM_API_KEY`
- Set the webhook URL in JotForm to `https://your-domain.com/api/ingest/jotform`
- Link the form ID under `/roles → edit role → JotForm ID`

### 6. Wire Calendly

```bash
npm run register-calendly-webhook
```

This script reads `CALENDLY_PERSONAL_ACCESS_TOKEN` and registers a webhook at `/api/ingest/calendly` for booking + cancellation events. It writes the signing secret to stdout — paste it into `CALENDLY_WEBHOOK_SIGNING_KEY` and redeploy.

Set `CALENDLY_BOOKING_URL` to the public URL of your interview-scheduling page; the dashboard's "Send interview invite" button drops this link into the candidate email.

### 7. Wire Resend

**Outbound:**
- Verify a sending domain in Resend
- Set `EMAIL_FROM` to an address on that domain
- Set `EMAIL_REPLY_TO` to the inbound address you want replies to hit

**Inbound (captures candidate replies):**
- In Resend, set up an inbound endpoint + webhook for `email.received` events pointing at `https://your-domain.com/api/ingest/email-reply`
- Copy the webhook signing secret into `RESEND_WEBHOOK_SECRET`
- The route fetches the email body via `GET /emails/{id}` because Resend's webhook only sends metadata

### 8. Wire Slack

Create a Slack app at https://api.slack.com/apps:
- Add bot scopes: `chat:write`, `channels:history`, `groups:history`, `im:history` (last three only if you want reply-from-Slack)
- Install to your workspace → copy the Bot User OAuth Token into `SLACK_BOT_TOKEN`
- Add the bot to the channel you want notifications in; copy the channel ID into `SLACK_CHANNEL_HIRING_APPS`
- (Optional) Enable Event Subscriptions pointing at `/api/ingest/slack-event` for the reply-from-Slack flow; copy signing secret into `SLACK_SIGNING_SECRET`

### 9. Deploy

```bash
npx vercel deploy --prod
```

Configure all the same env vars in Vercel. Vercel Cron is already wired in `vercel.json` — it hits `/api/cron/sync` every 30 minutes to backstop the webhooks in case any delivery fails.

---

## What the AI does

| Module | Model | What it does |
|--------|-------|--------------|
| `lib/grading/candidateSummary.ts` | `claude-haiku-4-5` | 3–5 bullet pre-interview briefing pinned to the candidate drawer |
| `lib/grading/applicationScore.ts` | `claude-sonnet-4-6` | 0–10 application-quality score before any interview |
| `lib/grading/interviewGrade.ts` | `claude-opus-4-6` | Full interview rubric (chemistry / commitment / coachable / ego / intellect) from the Grain transcript |
| `lib/grading/referralSource.ts` | `claude-haiku-4-5` | Categorizes "Where did you hear about this job?" answers into per-creator buckets for the Sources donut |
| `lib/email/draftReply.ts` | `claude-opus-4-6` | Drafts a reply email from a short instruction the recruiter types in Slack or the dashboard |

All prompts are server-only files you can tune. The email templates (`lib/email/templates/`) are plain functions — edit them to match your voice.

---

## Customising it

- **Tone of emails:** edit the templates under `src/lib/email/templates/`. They have plain-text + HTML versions.
- **AI scoring rubric:** the system prompts in `src/lib/grading/` are designed to be edited. They include the role's knowledge base inline when scoring.
- **Pipeline stages:** the canonical list lives in `src/lib/types.ts` as `PIPELINE_STAGES`. Add stages there, then add a migration if you want stage history.
- **Branding:** site title is in `src/app/layout.tsx`; favicon goes in `public/`.

---

## Recovering missed webhooks

If your inbound email webhook misses events (Resend retries a few times but eventually gives up), use:

```bash
npm run backfill-inbound-replies
```

This script lists recent emails from Resend's API, matches them to candidates by from-address + subject, and writes them as notes. Safe to re-run — it skips replies already attached.

---

## License

MIT. See [LICENSE](LICENSE). Use it, fork it, ship it.
