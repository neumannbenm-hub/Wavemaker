# Book and Gather Operations OS

The logged-in web app that runs Book and Gather's scheduling, workforce
planning, hotel operations and AI agents, for the short-term rentals
(OwnerRez) and the three hotels (Cloudbeds, Mews), on one shared core.

**Status: Phase 0 (scaffold and sign-in).** People can sign in, each role
sees only what it should, the Owner manages integrations and switches,
credentials are stored encrypted, and the background worker runs jobs.
Scheduling, jobs and decisions come in Phase 1.

The rules the app must never break are in [CLAUDE.md](CLAUDE.md). Every
decision is logged in [docs/decisions.md](docs/decisions.md).

---

## What's in the box

| Folder | What it is |
|---|---|
| `apps/web` | The website and mobile field view (Next.js). Hosted on Vercel. |
| `apps/worker` | The always-on background worker (job queue, syncs, later the browser-login agents). Hosted on Railway. |
| `packages/core` | Shared rules: access-code detector, log redaction, roles. |
| `packages/integrations` | One adapter per outside system. OwnerRez is read-only by design. |
| `packages/db` | Database types generated from the migrations. |
| `packages/agents` | The AI agent framework (Phase 2). |
| `supabase/` | Database migrations, row-level-security tests and fake sample data. |

## Cost

We build for free first and sign up only at go-live (see
[Go-live checklist](#go-live-checklist)). Prices change; check each vendor's
pricing page when you sign up.

| Service | When needed | About |
|---|---|---|
| Supabase Pro (database, sign-in, files) | Go-live | $25/month |
| Vercel Pro (website hosting) | Go-live | $20/month (1 deploying seat; staff don't count) |
| Railway (worker) | Go-live, or Phase 2 for real syncs | $5 plan + usage, about $10–15/month |
| Twilio (text alerts) | Phase 1, after A2P 10DLC approval | about 1.2¢ per text plus a few dollars a month for the number and campaign |
| Resend (sign-in and alert emails) | Before real staff sign in | free tier to start |
| xAI API (Grok agents) | Phase 2 | usage-based, roughly $20–80/month; capped in Settings |

---

## Try it locally (free)

You need: [Node.js 22](https://nodejs.org), [pnpm](https://pnpm.io)
(`corepack enable`), and [Docker Desktop](https://www.docker.com/products/docker-desktop/) running.

```bash
pnpm install
pnpm db:start            # starts a local database, sign-in and email catcher
cp .env.example .env.local
```

`pnpm db:start` prints local values. Put them in `.env.local` (and copy the
file to `apps/web/.env.local`):

| In `.env.local` | Value from `pnpm db:start` |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `API_URL` (usually `http://127.0.0.1:54321`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `PUBLISHABLE_KEY` |
| `NEXT_PUBLIC_SITE_URL` | `http://127.0.0.1:3000` |
| `DATABASE_URL` | `DB_URL` |

These local values only work on your own computer. Then:

```bash
pnpm db:reset            # loads the fake sample data
pnpm dev                 # website at http://127.0.0.1:3000
pnpm dev:worker          # in a second terminal: the worker
```

### Demo script (Phase 0)

Sign-in emails don't really get sent locally. They land in the email
catcher at **http://127.0.0.1:54324**. Open the newest email and click the link.

1. Go to http://127.0.0.1:3000 and you're sent to **Sign in**.
2. Sign in as `cleaner1@sample.test`. You see only **Sample Lakeview Cottage** and no Settings link.
   Typing `/settings` in the address bar sends you back home.
3. Sign out, and sign in as `gm.hotel@sample.test`. You see only **Sample Hotel A**.
4. Sign out, and sign in as `hk.lead@sample.test`. You see the three sample rentals; the archived one is marked read-only.
5. Sign out, and sign in as `owner@sample.test`. You're asked to set up two-step
   verification: scan the QR code with an authenticator app and enter the code.
   Now you see all 5 sample properties, plus **Settings** and **Audit log**.
6. **Settings → Integrations:** OwnerRez says "Read-only, always". Save a
   made-up key on Turno; it shows "Saved and encrypted" and is never displayed
   again. Turn Turno writes on and off.
7. **Settings → System check:** press **Run test job**. Status goes to
   **completed** once the worker has run it.
8. **Audit log:** every change you made is listed, with before and after.
   Closet codes show as `[restricted]`.
9. Switch the language to **Español** in the header, and the main screens change.

Sample sign-ins: `owner@`, `gm.hotel@`, `hk.lead@`, `cleaner1@`,
`maintenance1@`, `contractor1@`, `frontdesk1@` (all `@sample.test`). All
sample rows are marked `is_sample = true`.

---

## Go-live checklist

Do these in order when you're ready for real staff. Never paste a key into
chat or into a file in this repo. Enter each one only where listed.

1. **Supabase** (supabase.com): create an organization on the **Pro** plan and one project.
   - Link and push the database: `pnpm exec supabase link --project-ref <ref>` then `pnpm exec supabase db push`.
     (Don't load `seed.sql` into the real project.)
   - **Authentication → Sign In / Providers:** Email on, "Allow new users to sign up" **off** (invite-only).
   - **Authentication → Multi-Factor:** TOTP (authenticator app) **on**.
   - **Authentication → URL Configuration:** Site URL = your app address; add `https://<your-app>/auth/confirm` to Redirect URLs.
   - **Authentication → Emails → SMTP:** connect **Resend** (smtp.resend.com, your Resend API key as the password). The built-in sender is for testing only.
   - Add yourself: **Authentication → Users → Invite**, then in the SQL editor create your `people` row and an `owner` membership with `all_properties = true`.
2. **Vercel** (vercel.com, **Pro** plan): import this GitHub repo, set **Root Directory** to `apps/web`, and add these environment variables:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Supabase → Project Settings → API),
   `NEXT_PUBLIC_SITE_URL` (your app address), `DATABASE_URL` (Supabase → Connect → Session pooler).
3. **Railway** (railway.com, Hobby plan to start): new project → deploy from GitHub repo. It uses
   `apps/worker/railway.json` and `apps/worker/Dockerfile`. Add the variables `DATABASE_URL` and `LOG_LEVEL=info`.
   Health check: `/health`.
4. In the app as Owner: **Settings → System check → Run test job**, which proves the website, database and worker are connected.

### Where every key goes

| Key | Where you enter it |
|---|---|
| Supabase URL and publishable key | Vercel environment variables |
| `DATABASE_URL` | Vercel **and** Railway environment variables |
| Resend API key | Supabase → Auth → SMTP (and Railway, Phase 1) |
| `XAI_API_KEY` (Grok) | Vercel and Railway (Phase 2) |
| Twilio SID, token, number | Railway (Phase 1, after A2P 10DLC approval) |
| OwnerRez, Turno, Cloudbeds, Mews, Gmail, … | **In the app: Settings → Integrations** (encrypted in Supabase Vault) |

### Text alerts: A2P 10DLC (Phase 1, you do this)

US carriers require business texting to be registered. In the Twilio console,
register your **brand** and a **campaign** ("staff alerts to opted-in
employees and contractors") before texts go to real phones. Until it's
approved, the app keeps texts in stub/test mode.

---

## Safety checks that run automatically

| Check | Command | Proves |
|---|---|---|
| Unit tests | `pnpm test` | Access-code detection, log redaction, OwnerRez read-only in API, MCP and browser modes |
| Database tests | `pnpm test:db` | RLS on every table, each role's visibility, no deletes, door codes rejected, OwnerRez writes impossible, credentials unreadable |
| End-to-end | `pnpm test:e2e` | Sign-in per role, MFA for the Owner, write-only credentials, the worker completing a job |
| OwnerRez guard | `pnpm check:guards` | No code can send a non-GET request to OwnerRez or register a webhook there |
| Secret scan | gitleaks (CI and pre-commit) | No keys committed, anywhere in history |
| Bundle check | `node scripts/check-client-bundle.mjs` | No secret reaches the browser |

CI (GitHub Actions) runs all of these on every push. Run `pnpm db:reset`
before `pnpm test:e2e` locally, so the sample Owner starts without MFA set up.

### Secret scanning before each commit

Install [gitleaks](https://github.com/gitleaks/gitleaks#installing) (`brew install gitleaks` on a Mac),
then run `pnpm exec lefthook install` once. Every commit is scanned first.

---

## Adding an agent (Phase 2)

Agents are configuration plus optional custom tools. Phase 2 adds the
registry in `packages/agents`, and this section will list the exact steps.
Agents use Grok through the xAI API. Guardrails live in the tool layer, not
in prompts: there is no send tool, no delete tool, and OwnerRez is read-only.
