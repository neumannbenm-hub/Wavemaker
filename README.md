# Book and Gather Operations OS

The logged-in web app that runs Book and Gather's scheduling, workforce
planning, hotel operations and AI agents, for the short-term rentals
(OwnerRez) and the three hotels (Cloudbeds, Mews), on one shared core.

**Status: hotel operations platform (5a–5g: room board, housekeeping tasks, staff web app, inspections, maintenance with parts and materials, inventory, supervisor dashboard, guest requests, reports, go-live checklist), pilot: The Warren; tickets, supplies, claims and vendors, on top of workforce planning (Phase 3) and Phase 1 (properties, scheduling, decisions, field app). Still on sample data: live connections and AI agents come next.** Every
rental has an information page (imported once from Notion, then edited
here), access codes are encrypted and revealed only to the right people on
the right days, turnovers are generated from bookings, managers assign work
on a schedule board with live conflict checks, decisions show up on the
record they're about, alerts go out by text/email (test mode until you switch
them on), and cleaners work from their phones. The app is styled in the
Book N' Gather brand (slate, cream and mist; Averia Serif Libre and Source
Serif 4), with a sidebar on computers and a tab bar on phones.

**Build order (Ben, Nov 28):** every screen and non-AI feature first, AI
agents last. Done: design pass, workforce planning, work categories, tickets, supplies, claims and
vendors. Next: the hotel platform, then live OwnerRez/Turno connections, then
the AI agents. Until then all connections run on fake data.

The rules the app must never break are in [CLAUDE.md](CLAUDE.md). Every
decision is logged in [docs/decisions.md](docs/decisions.md).

---

## What's in the box

| Folder | What it is |
|---|---|
| `apps/web` | The website and mobile field view (Next.js). Hosted on Railway. |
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

**Starting cheap (what we're doing first): about $5–10 a month.**

| Service | Plan | About | What it does |
|---|---|---|---|
| Supabase | Free to start | $0 | Database, sign-in, photos |
| Railway | Hobby | $5/month including $5 of use; about $5–10 in total | Runs the website **and** the background worker |
| Resend | Free | $0 (3,000 emails a month) | Sign-in and alert emails |
| Twilio | When you want texts | about 1.2¢ per text plus a few dollars a month | Text alerts (after A2P 10DLC approval) |
| xAI API (Grok agents) | Phase 2 | usage-based, roughly $20–80/month; capped in Settings | AI agents |

**When to move Supabase to Pro ($25/month):** before photos reach the free plan's 1 GB (roughly
500–1,000 photos), and before you rely on it for payroll records. The free plan has no
backups you can restore, and it pauses a project nobody has used for 7 days.

The website runs on Railway rather than Vercel: Vercel's free plan is for non-commercial use only
(a business needs Pro at $20/month), and Railway already runs the worker.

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

### Demo script (Phase 1)

Sign-in emails don't really get sent locally. They land in the email
catcher at **http://127.0.0.1:54324**. Open the newest email and click the link.
Start the worker too (`pnpm dev:worker`): it syncs fake bookings every few minutes.

**As the Owner** (`owner@sample.test`; first time, set up two-step verification):

1. **Settings → Integrations → OwnerRez → Sync now.** Within seconds the health
   panel shows a successful sync. "Sample Bayview Cottage" appears under
   *Listings with no property in the app yet*, with a **Create property** link.
2. **Schedule.** Turnovers appear for the sample rentals. One at Sample Dune
   House is flagged **window too short** (an early check-in).
3. **Settings → Integrations → Simulate a booking change** (stub only): cancel a
   booking. After the sync, its turnover is cancelled and the previous
   turnover's window grows.
4. **Settings → Notion import → Run dry run.** Check the report (4 fake
   properties, codes shown only as dots, owner pages skipped), type IMPORT and
   approve. The properties appear under **Properties**, with their sections,
   wifi and encrypted codes. Press **Reveal** on a code; the reveal is logged.
5. **Properties → Add property.** Create one; it starts with the standard
   sections and a "missing information" list. Try typing "door code 1234" into
   a section: it's refused. Add the code under **Access codes** instead.

**As the housekeeping lead** (`hk.lead@sample.test`):

6. **Schedule → By person.** Drag a turnover onto *Test Cleaner 1*. Drag a
   second, overlapping job onto them: a conflict box explains why. Choose
   **Assign anyway**: the job gets a red **decision** badge.

**Back as the Owner:**

7. **Home → Needs your attention** lists the conflict. Click it: it opens on the
   job itself. Answer **Unassign** right there. The schedule updates, and the
   answer is in the **Audit log**.

**As the cleaner, on a phone** (`cleaner1@sample.test`; or narrow your browser):

8. **Me → Text alerts:** enter a number and tick the consent box. Texts aren't
   live, so the 6-digit code appears under *Recent alerts to me*. Enter it.
9. **My day → the job → Check in.** Codes for the property can be revealed today.
   Try **Finish job**: it's blocked until every item is ticked and every
   required photo is added. Add photos (turn on airplane mode for one: it waits
   and uploads when you're back). Report a problem marked urgent. Finish the job.

Reminders and escalation run on their own: an unanswered decision reminds the
Owner halfway to its due time and escalates at the due time (by text, push
and email, respecting quiet hours). Replying STOP to a text turns texts off at once.

Sample sign-ins: `owner@`, `gm.hotel@`, `hk.lead@`, `cleaner1@`,
`maintenance1@`, `contractor1@`, `frontdesk1@` (all `@sample.test`). All
sample rows are marked `is_sample = true`.

### Demo script (Phase 3: workforce planning)

Run `pnpm db:reset`, start the website and the worker, and sign in as the Owner.

1. **Settings → Integrations → OwnerRez → Sync now** (and Cloudbeds/Mews), so the fake bookings are in.
2. **Workforce → Coverage → Recalculate now**, then refresh. The grid shows hours of work vs
   schedulable staff hours for the next two weeks. *Sample Hotel B* has guests but nobody on
   staff, so every day is red ("short").
3. Click a red day. It opens the **Schedule** on that week: the day headers say *Short-staffed*,
   and the coverage decision is right there. Answer **Flag a hiring need**.
4. **Workforce → Hiring needs** lists the suggestion. Nothing is posted anywhere.
5. **Workforce → Labor cost** (this month): Lakeview shows **$110.00** (one turnover at the
   cleaner's $110 Lakeview rate); Dune House **$109.00** (2 h maintenance × $32 + 1 h contractor × $45).
6. **Workforce → Payroll → New pay period** covering the last week. The period shows one item
   that needs a look (a job with no check-in times) as a decision. **Approve as is**, then **Export CSV**.
7. **Settings → Work categories**: every job has a category (Cleaning, Maintenance, Inspection, …).
   Add your own (e.g. Snow removal) with a color, the skill it needs and its usual length; then pick it
   on **New job**, filter the **Schedule** by it, or view **By category**.
8. **Workforce → Pay rates / Standards**: add or retire a rate or a minutes-per-room standard
   (Owner only; managers can read standards; staff see only their own rate).

How the numbers work: work = scheduled jobs at their estimated minutes + hotel rooms checking out or
staying over × the standard minutes for the room type. Available = each person's weekly
availability minus approved time off, split evenly across the areas they work in, times the
utilization target (85%). A day is short when work exceeds that by more than 60 minutes. All of
these are settings.

### Demo script (tickets, supplies, claims, vendors)

Run `pnpm db:reset`, start the website and the worker, and sign in as the Owner.

1. **Tickets → New ticket** at Sample Lakeview Cottage, vendor *Sample Plumbing Co*. On the ticket:
   add a photo, press **Draft email to Sample Plumbing Co** (opens a draft in your own email app;
   the app sends nothing), then **Make a job**: it appears on the schedule under Maintenance.
2. **Properties → Sample Lakeview Cottage → Supplies.** As the cleaner (`cleaner1@sample.test`),
   count *Toilet paper* as 3. Back as the Owner, the property has a draft order (Lakeview's items
   only) with an **Approve supply order** decision right on that page. Approve it, copy the list,
   then **Mark ordered** and **Mark received**: stock goes back up to par.
3. **Claims → Sample: stained sofa cushion.** Add a photo or pick one from the property's recent
   checklist photos, then **Send for approval**. The approval appears on the claim; until it's
   approved there is no way to mark it filed. Approve, then record it as filed with the platform's reference.
4. **Vendors → Sample Plumbing Co**: documents with expiry dates (the sample insurance expires in
   20 days, so the daily reminder emails the Owner) and the vendor's ticket history and cost.

### Demo script (5a: room board, pilot hotel)

*Sample Hotel B* (on Mews, fake data) stands in for The Warren until the live connection.
Run `pnpm db:reset`, start the website and the worker.

1. As the Owner: **Settings → Integrations → Mews → Sync now**, then **Hotels → Sample Hotel B**.
   The board shows each room by floor: status, Do Not Disturb, vacant/arriving/due out/stayover with
   times, open work orders, and what the booking system says when it differs. Arrivals that aren't
   ready yet are listed at the top.
2. Open the same board in a second window as the room attendant (`attendant1@sample.test`, on a
   phone or a narrow window). Open room 104 → **Start cleaning** → **Mark clean**. The Owner's board
   changes within a second, without reloading. Attendants can't mark rooms inspected or out of order.
3. As the Owner, open room 203 → **Take out of order** with a reason: the room goes grey and a work
   order opens (it's on **Tickets** too).
4. Write-back to Mews is **off**: nothing is sent. Turn it on under **Settings → Integrations → Mews**
   (Owner only), mark a room inspected, and an approval appears on the board; only after **Send to
   booking system** is the write made (stub mode: recorded, nothing real) and logged.
5. **Rooms & floors** sets up each hotel's floors/zones, rooms, room types and booking-system room IDs.

### Demo script (5b: automatic housekeeping tasks, pilot hotel)

1. As the Owner: **Hotels → Sample Hotel B → Settings & rules.** Everything is this hotel's own and
   editable: automatic tasks on/off, stayover cadence (every day … only on request), skip on DND,
   minutes or credits, shift hours, staff languages, overload warning, each task rule (on/off,
   priority, minutes, name) and minutes/credits per room type.
2. **Preview today & tomorrow** lists exactly which room tasks the bookings produce, and how many would
   be new, changed or cancelled. Nothing changes until **Apply now** (or the next booking sync).
3. Change stayovers to *Only on request*, preview (the stayovers would be cancelled), apply, then set
   it back.
4. **Assign rooms**: today's tasks, orange = a guest arrives today (earliest first). Drag rooms onto
   the attendant, or use **Give a floor to…**. Give them more than their hours and a decision appears.
5. As the attendant (`attendant1@sample.test`), open the room task under **My day**: **Check in** puts
   the room *In progress* on the board, **Finish job** makes it *Clean* and creates its inspection.
   On a room's page, a task can be skipped (guest declined / Do Not Disturb).

Late checkouts re-time their clean, cancellations cancel their tasks, room moves clean the room the
guest left, and a room blocked in the booking system gets one work order. Syncing again never
creates duplicates.

### Demo script (5c: hotel staff on their phones)

It's the same website, not an app-store app. Staff open it in their phone's browser; "Add to Home
Screen" gives them an icon and lets it open full screen.

1. Assign rooms to `attendant1@sample.test` (Hotels → Sample Hotel B → Assign rooms) and sign in as them
   on a phone (or a narrow window). **My rooms** lists today's rooms by floor, in order; rooms with an
   arriving guest show the arrival time. Loading this page also saves every room on the phone.
2. Turn on airplane mode. Open a room: **Start**, tick the checklist, add the required photos
   (they wait on the phone), report a problem, log a lost item, **Finish room**. The page says what's
   waiting to send. Turn airplane mode off: photos upload, then everything is applied in order: the room
   is clean on the board, time on task is recorded with the real (offline) times, the problem is a work
   order on that room, and the lost item is waiting for a supervisor. Nothing is applied twice.
3. If a supervisor reassigned the room meanwhile, the phone shows a plain message that the change
   wasn't saved.
4. Switch the attendant to Spanish (Me → language): the staff screens and the checklist are in Spanish.
5. As the Owner: **Settings & rules → Room checklists**. Make the hotel's own copy (for all rooms or
   one room type), edit items in English and Spanish, mark photos as required, and add a reference
   photo ("how it should look"). **Lost & found** on the board matches items to the guest's stay.

### Demo script (5d: inspections and quality)

1. As the Owner: Hotels → Sample Hotel B → **Settings & rules → Inspections**. Set the pass mark
   (default 90 out of 100) and the spot-check share (default 100% = every room). Rooms with a guest
   arriving today and re-cleans are always inspected.
2. **Room checklists**: inspection items have **points**, a **critical** box (failing it fails the room
   whatever the score) and **if it fails**: re-clean, work order, or just note it. A checklist that has
   been used is locked so past results stay exactly as inspected; press **Start new version** to change it.
3. When an attendant finishes a room, it appears under **Quality → Waiting for inspection**. Press
   **Take and inspect**; it opens on your phone screen. Press **Start**, mark each item **Pass** or **Fail**,
   add the photo, **Finish inspection**.
4. If it fails: the room goes back to dirty, the same attendant gets a **re-clean** listing exactly the
   failed items (only those are on its checklist), and each "work order" item becomes a work order on
   the room. The re-clean is inspected again when it's done. If it passes, the room is inspected.
5. **Quality** shows the pass rate, average score and re-cleans for 7, 30 or 90 days, by attendant, by
   inspector and by room type (weakest first), and recent failures. Open one to see every item, the
   re-clean, the work orders and the audit trail of every change.

### Demo script (5e: maintenance, equipment and vendor work orders)

1. As the Owner: **Maintenance** in the menu. **Work orders** lists open repairs and planned work at
   every property, most urgent first. Repairs come from the room board, staff reports, inspections or
   **New work order**.
2. **New work order** at Sample Hotel B, Room 102, with **Take the room out of order** ticked: the room
   is out of order on the board straight away. Pick the vendor *Sample Heating & Air*: the work order
   warns that there's no insurance certificate on file, and **Draft email** opens a ready-written email
   in your own email app (nothing is sent by the app; no door codes go in it). After you send it, press
   **I sent it** and the work order shows as waiting on the vendor.
3. Close it: status **Done** needs a note of what was done (plus labor minutes and cost). The room goes
   back to **dirty** so housekeeping cleans it before the next guest. Every change is in its history.
4. **Equipment** lists what's installed at each property (make, model, serial, warranty, service vendor).
   Open *Room 101 PTAC unit*: its work orders, total spent, schedules and files (manuals, warranty).
   **Report a problem** opens a work order linked to it, and it shows as **Needs repair** until done.
5. **Schedules** is planned upkeep (e.g. clean the PTAC filter every 3 months). Each due date becomes one
   work order a set number of days ahead, every morning, or press **Make them now**. A planned job that
   takes a room out only does so once work starts.
6. Sign in as `maintenance1@sample.test`: **Maintenance** shows only their property's work orders; they
   can update and close them, add equipment and photos, but schedules are set by managers.

### Demo script (5f: inventory, supervisor dashboard, labor and payroll)

1. As the Owner: Hotels → Sample Hotel B → **Today**. Rooms by status, arriving guests whose room
   isn't ready yet (red when the guest is due within the hour), each attendant's progress with minutes
   to go against the time left in their shift ("behind pace" when they can't finish), rooms waiting for
   inspection, rooms held by repairs and supplies running low. It updates live.
2. **Supplies** (Properties → Sample Hotel B → Supplies): each item can say what one checkout clean and
   one stayover use (fractions are fine: 0.5 = one every second room), its storage closet and its cost.
   Every finished clean draws stock down by itself; a low item joins the hotel's own draft order, as
   before. A recount replaces the estimate.
3. **Labor** (from Today): minutes and labor cost per occupied room, supplies per occupied room, by day,
   and each attendant's productivity against the room-type standards (100% = on standard; re-cleans count
   as extra time). Set a target minutes per occupied room; days over it are highlighted.
4. Payroll now pays hotel rooms by the time actually worked (pauses left out). An approved pay period has
   a second export, **Hours by day (CSV)**: date, person, property and hours, for a payroll provider's
   hours import (nothing is sent anywhere).

### Demo script (5g: guest requests, reports, go-live)

1. Hotels → Sample Hotel B → **Guest requests** (front desk and supervisors). Log a request on a room:
   *Extra towels* goes to the attendant who has that room today and shows on their phone (My rooms →
   Guest requests → **Done**); *Room too hot or cold* opens a work order on the room, and closing the work
   order closes the request. Each type has a due time (e.g. 20 minutes); urgent ones are due within 15.
   Overdue requests show in red, here and on **Today**. Nothing is sent to the guest.
2. Supervisors can make the hotel's own list of request types (English and Spanish), choose who
   handles each (housekeeping, maintenance or the front desk) and how soon it's due.
3. **Reports**: the last 7 or 30 days of housekeeping (minutes and cost per occupied room), quality (pass
   rate, re-cleans), maintenance (opened, closed, time to close, cost), guest requests (on time, by type),
   supplies and each attendant's productivity. **Download (CSV)** gives the same numbers as a spreadsheet.
4. **Go-live**: the checklist for running a hotel on the app. Most steps are checked from the setup (rooms
   with type and floor, a time standard for every room type, attendants with their own login, a
   supervisor, the booking system connected and no sample rooms left); a supervisor confirms the rest
   (staff shown the app, a trial day, a paper fallback). Set the go-live date. The sample hotel shows
   "Not ready yet" because it runs on sample data, which is right.

### Demo script (parts and materials on work orders)

1. Sign in as the sample owner. Open **Maintenance**, then any open work order at Sample Hotel B.
2. Under **Parts and materials**, pick **PTAC filter** in "From this property's stock", enter 2 and
   press **Take from stock**. The property's Supplies page now shows 2 fewer filters. If that takes it
   to its reorder point, it joins that property's own draft supply order.
3. In "Bought for this job", enter what was bought, the cost each and where from, then **Add bought item**.
   The parts total and the work order's **Total cost** (parts plus the vendor / other cost) update.
4. **Remove** a stock line entered by mistake: the filters go back on the shelf. The line is archived,
   not deleted.
5. Close the work order. Maintenance staff can no longer change the list; a manager still can.
   The equipment's history and the hotel report (**Cost of closed work**) include parts.
6. Add your own parts on a property's **Supplies** page with the category **Maintenance part**.

### Demo script (recurring work: deep cleans, repeating jobs, planned maintenance)

1. Sign in as the sample owner and open **Recurring work** in the menu. Every repeating job is here,
   with filters for deep cleans, other repeating jobs and maintenance. (Maintenance → Schedules opens it too.)
2. Add a schedule: kind **Deep clean**, property Sample Hotel B, every 1 week, next due today,
   **Rooms each time** 2. The card shows the rotation: how many rooms, how often each gets one, and which
   rooms have gone longest (or never had one).
3. Under **Make what's due now**, pick Sample Hotel B and press the button. Two deep cleans appear, for
   the rooms longest without one, skipping rooms with a guest staying. Pressing again makes nothing new.
4. Assign one to the sample room attendant on the **Assign** board. On their phone it shows as
   **Deep clean** with the deep-clean checklist (English and Spanish). Finishing it marks the room clean.
5. A rental deep clean (for example Sample Lakeview Cottage every 3 months) is placed on the first day
   from the due date with no guest staying.
6. **Other repeating job** covers anything else (landscaping, pool, smoke alarms) in its work category,
   assigned to whoever you choose. **Maintenance** still makes work orders, as before.
7. Edit the deep-clean checklists like any other under the hotel's **Checklists** page.

### Demo script (cleaners reporting problems at a house)

1. Sign in as the sample cleaner (`cleaner1@sample.test`) and open a job from **My day**.
2. Under **Report a problem**, pick **Broken**, **Damaged**, **Missing** or **Other problem**, say what's
   wrong, add details and **Add photos** (several at once; tap × to drop one). Tick **Urgent** to alert
   the managers by text right away. **Send report**.
3. The report is sent first, then the photos upload. With a weak signal they wait on the phone and
   upload when it's back. **Reported on this job** lists everything the cleaner reported there, with photos.
4. As the owner, open **Tickets**: each report is a ticket for that property showing the kind, the
   photos, and a link to the job it came from. For **Damaged** or **Missing**, **Start a claim** is offered.

### Demo script (time clocks: day clock and project clock)

1. Sign in as the sample maintenance tech (`maintenance1@sample.test`). **My day** (and Maintenance)
   shows the **Day clock**. Press **Clock in**.
2. Open one of their work orders (or a maintenance job) and press **Start timer** on the **Project clock**.
   Starting another job's timer pauses the first: one timer at a time. Forgot to clock in? Starting a
   timer clocks you in.
3. Press **Clock out** at the end of the day. It also stops any timer still running.
4. Sign in as the sample owner and open **Workforce → Time clock**. Each person's day shows time
   clocked (paid), time on projects (charged to each property) and **between jobs** (driving, pickups:
   company time), with the charge per job. **Fix this time** corrects a forgotten clock-out, with a reason
   (kept in the audit log).
5. **Download CSV** gives one spreadsheet for the dates shown: every day clock, every block of project
   time with its charge rate and charge, the time between jobs, and parts used on work orders.
6. Charge rates are set per type of work (sample: Maintenance $65/hour), optionally different for one
   property. **Rounding** rounds each block up (for example to 15 minutes) for charges only.
7. Turn the project clock on for any type of work under **Settings → Categories** (Maintenance is on to
   start), and the day clock on or off per person on their **People** page. A work order can be marked
   not billable (company time). No location is recorded.
8. **Payroll** pays people on the day clock for their clocked hours (driving between jobs included) at
   their hourly pay rate, or, if they have none, the hourly rate for the type of work they do most (sample:
   Maintenance $32/hour). Their jobs are counted but not paid twice. A forgotten clock-out, or a day-clock
   person with no hourly rate, shows under **Needs a look** before you approve. The hours-by-day CSV gives
   them one row per day.

---

## Go-live checklist

Do these in order. Never paste a key or password into chat or into a file in this repo.
Enter each one only where listed.

### 1. Supabase (database, sign-in, photos)

1. Sign up at **supabase.com** (GitHub sign-in is easiest). **New project**, Free plan, name
   `book-and-gather`, region **East US**. Click **Generate** for the database password and keep it
   in your password manager.
2. **Authentication → Sign In / Providers:** Email on; "Allow new users to sign up" **off** (invite-only).
3. **Authentication → Multi-Factor:** TOTP (authenticator app) **on**.
4. **Authentication → Emails → SMTP:** connect **Resend** (step 2 below) so sign-in emails really arrive.
   The built-in sender is for testing only and sends just a few emails an hour.
5. **Authentication → Users → Add user → Create new user:** your email, any strong password (sign-in
   uses an emailed link, not this password), tick **Auto Confirm User**.
6. Database password: use **letters and numbers only**. Symbols such as `#`, `?`, `@` or `/` break
   the connection string.

### 2. Resend (emails)

Sign up at **resend.com**, add and verify your domain (it gives you a few DNS records to add where
your domain is managed), and create an API key. Enter it in Supabase → Authentication → Emails →
SMTP: host `smtp.resend.com`, port `465`, user `resend`, password = the API key, and a sender
address on your domain.

### 3. Build the database (no typing commands)

1. In Supabase press **Connect** and copy the **Session pooler** connection string. Put your
   database password in place of `[YOUR-PASSWORD]`.
2. On GitHub: this repo → **Settings → Secrets and variables → Actions → New repository secret**.
   Name `SUPABASE_DB_URL`, value = that connection string. Only GitHub can read it.
3. **Actions → Set up database → Run workflow.** The first time, fill in your email (the user you
   created) and your name: it builds every table and makes you the Owner. Run it again (with the
   email empty) after each update to apply new changes. Sample data is never loaded.

### 4. Railway (website and worker)

1. Sign up at **railway.com** with GitHub. The free trial is enough to start; move to **Hobby**
   ($5/month) before staff rely on it. Let Railway see only the **Wavemaker** repo.
2. **New project → GitHub Repository → Wavemaker.** Railway finds two services; rename them `web`
   and `worker`. In each service's **Settings**, make sure **Root Directory**, **Custom Build
   Command**, **Custom Start Command** and **Railway Config File** are all empty.
3. `web` → **Settings:** Healthcheck Path `/api/health`; **Networking → Generate Domain** (port 3000).
   **Variables:**
   - `RAILWAY_DOCKERFILE_PATH` = `apps/web/Dockerfile`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Supabase → Project Settings → API)
   - `NEXT_PUBLIC_SITE_URL` = `https://${{RAILWAY_PUBLIC_DOMAIN}}` (Railway fills in the address)
   - `DATABASE_URL` = the Session pooler connection string from step 3
   - `PORT` = `3000`
   - `SUPABASE_SECRET_KEY` = Supabase → Project Settings → API Keys → **Secret keys** (only used to
     email sign-in invitations from People → Add person)
4. `worker` → **Settings:** Healthcheck Path `/health` (no public domain needed). **Variables:**
   - `RAILWAY_DOCKERFILE_PATH` = `apps/worker/Dockerfile`
   - `DATABASE_URL` (same), `PUBLIC_APP_URL` = `https://${{web.RAILWAY_PUBLIC_DOMAIN}}`
   - `PORT` = `8080`, `LOG_LEVEL` = `info`
   - For alert emails later: `RESEND_API_KEY`, `RESEND_FROM`. For text replies (STOP) later:
     generate a worker domain and set `WORKER_PUBLIC_URL` to it.
5. Press **Deploy**. Building takes a few minutes.
6. Back in Supabase → **Authentication → URL Configuration:** Site URL = your `web` address; add
   `<your web address>/auth/confirm` to Redirect URLs.

(Railway's config files are being retired on 1 January 2027, so these settings live on the
services themselves.)

### 5. Check it works

Open your app address, sign in with the emailed link, and set up two-step sign-in with an
authenticator app. Then **Settings → System check → Run test job** proves the website, database
and worker are connected. Turn on **email.live** in Settings → Feature switches when you want
alert emails to really go out.

### Adding people

**People → Add person** (Owner only): name, email, role, where they work (one property, a group,
or all properties) and the language for their screens. Press **Add and send invite**: they get an
email from Supabase with a sign-in link, and only see the places you chose. Until they sign in, they
show as **Not signed in yet**, and their page has a **Send sign-in invite** button to send it again.
This needs `SUPABASE_SECRET_KEY` on the Railway `web` service (step 4.3). Until Resend is connected,
Supabase only sends a few emails an hour, so invite a few people at a time.

### Where every key goes

| Key | Where you enter it |
|---|---|
| Supabase URL and publishable key | Railway `web` variables |
| `SUPABASE_SECRET_KEY` | Railway `web` only (for sign-in invitations) |
| `DATABASE_URL` | Railway `web` and `worker` variables, and the GitHub secret `SUPABASE_DB_URL` |
| Resend API key | Supabase → Auth → SMTP (and Railway, Phase 1) |
| `XAI_API_KEY` (Grok) | Railway `web` and `worker` (Phase 2) |
| Twilio SID, token, number | Railway (after A2P 10DLC approval) |
| `RESEND_FROM` | Railway |
| `PUBLIC_APP_URL`, `WORKER_PUBLIC_URL` | Railway |
| OwnerRez, Turno, Cloudbeds, Mews, Gmail, … | **In the app: Settings → Integrations** (encrypted in Supabase Vault) |

### Text alerts: A2P 10DLC (Phase 1, you do this)

US carriers require business texting to be registered. In the Twilio console,
register your **brand** and a **campaign** ("staff alerts to opted-in
employees and contractors") before texts go to real phones. Until it's
approved, the app keeps texts in stub/test mode.

When it's approved: add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and
`TWILIO_FROM_NUMBER` to Railway; in the Twilio console set the number's
"A message comes in" webhook to `<WORKER_PUBLIC_URL>/twilio/inbound`; then turn
on **sms.live** in Settings → Feature switches. Staff still have to opt in
themselves on their **Me** page.

### Connecting a hotel to Mews

Step by step, with what to ask Mews and the hotel for: [docs/connecting-mews.md](docs/connecting-mews.md).
In short: get a **client token** from Mews and an **access token** from the hotel's Mews admin,
enter both in **Settings → Integrations → Mews** (mode API), press **Sync now**, then link the
Mews hotel to the property. Rooms link themselves by room number. Nothing is written to Mews
unless you turn writes on, and then each write needs an approval on the room board.

### Connecting the Cloudbeds properties

Step by step: [docs/connecting-cloudbeds.md](docs/connecting-cloudbeds.md). In short: create one
**organization API key** in Cloudbeds (Account → Apps & Marketplace → API Credentials) with
read:hotel, read:room, read:reservation and read:housekeeping, covering 27 on Park, The Windmoor
and The Emery Estates; enter it in **Settings → Integrations → Cloudbeds** (mode API); **Sync now**;
then create or link each property. Read-only: nothing is ever written to Cloudbeds.

### Connecting Notion for the one-time import

1. In Notion: **Settings → Connections → Develop or manage integrations → New
   integration** (internal, read content only). Copy its token.
2. On the **Property Management Properties** page: **••• → Connections → Add**
   your integration (this shares that page and everything under it).
3. In the app: **Settings → Integrations → Notion**: mode **API**, paste the
   token, save. Then **Settings → Notion import**: paste the page link, run the
   dry run, review, approve.

---

## Safety checks that run automatically

| Check | Command | Proves |
|---|---|---|
| Unit tests | `pnpm test` | Labor forecast, coverage, pay rates and payroll against a hand-checked sample; code detection and redaction; OwnerRez read-only in stub, API, MCP and browser modes (same contract tests); Notion parsing; turnover windows and time zones; conflict checks; quiet hours; retries and rate limits; Twilio signatures |
| Database tests | `pnpm test:db` | RLS on every table, who sees what, no deletes, codes only in the encrypted store, reveal rules and logging, idempotent sync, decision routing, pay and payroll visible to the Owner only, payroll frozen on approval, one property per supply order, no claim filed without approval, room status rules, PMS write-back only with the switch and an approval, room tasks applied idempotently, task progress moving room status, time on task, finish rules, hotel problems as work orders, lost & found privacy |
| End-to-end | `pnpm test:e2e` | Sign-in and MFA, Notion import, Add property and codes, drag-and-drop conflicts answered on the job, text opt-in and STOP, reminders and escalation, a cleaner finishing a job on a phone (incl. offline photo), a coverage gap answered on the schedule, labor cost and payroll CSV export, tickets to jobs, supply orders approved on the property's page, claims approved before filing, vendor expiry reminders, a live room board for two people, Mews write-back gated, room tasks from bookings with editable rules and preview, assignment with overload decisions, a room finished in airplane mode syncing correctly on iPhone- and Android-sized screens, Spanish screens and checklists, room-type checklists |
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
