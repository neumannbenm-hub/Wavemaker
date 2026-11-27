# Decisions

One line per decision. Newest at the bottom.

- 2026-11-27 — This build prompt is the full spec; there is no separate Nov 16 document to follow. (Ben)
- 2026-11-27 — Sign-in is email magic link only (no Google sign-in); staff aren't on a company Google domain. (Ben)
- 2026-11-27 — Sign-in is invite-only: the Owner adds people; unknown emails can't create accounts.
- 2026-11-27 — MFA uses an authenticator app (TOTP), required for the Owner and anyone with all-property access, and enforced in the database (RLS returns nothing until MFA is passed).
- 2026-11-27 — Decision routing default: everything goes to Ben; reminder at 50% of time to due, escalation at due. GM delegation is a later setting. (Ben)
- 2026-11-27 — Ben will create a separate read-only OwnerRez user for browser-login mode, as a second layer on top of the code guards. (Ben)
- 2026-11-27 — AI agents run on Grok (xAI API, billed separately from the consumer Grok subscription), behind a swappable LlmProvider adapter. Replaces Anthropic in the original stack. (Ben)
- 2026-11-27 — Build free first: local Supabase, local worker, stub integrations and SMS; sign up for Supabase Pro, Vercel Pro and Railway at go-live. (Ben)
- 2026-11-27 — Monorepo with pnpm workspaces: apps/web, apps/worker, packages/core, db, integrations, agents.
- 2026-11-27 — Hard rules renumbered 1–11 in CLAUDE.md (the prompt listed rule 11 between 8 and 9).
- 2026-11-27 — Every table goes through app.setup_table(): RLS on, grants revoked, no delete trigger, access-code trigger, audit trigger. A database test fails if a table is missed.
- 2026-11-27 — Closet codes and wifi passwords live only in property_access_info, and are masked in the audit log.
- 2026-11-27 — Phase 0 property_access_info is visible to all field roles at that property; Phase 1 narrows cleaners and contractors to properties where they have an assigned job.
- 2026-11-27 — The web app only enqueues jobs (pg-boss, same Postgres); the Railway worker runs them. Worker runs TypeScript directly with tsx.
- 2026-11-27 — Phase 0 uses a few hand-written UI components in shadcn style; full shadcn/ui components are added in Phase 1 when screens need them.
- 2026-11-27 — Next.js 16 "proxy" (formerly middleware) only refreshes the session and sends signed-out visitors to /login; permissions are checked on each page and by RLS.
- 2026-11-27 — Redirects are built from NEXT_PUBLIC_SITE_URL, never from the request's Host header.
- 2026-11-27 — Gitleaks runs before every commit (lefthook) and on the full history in CI; a separate CI check fails if any secret reaches the browser bundle.
- 2026-11-27 — Every rental gets a property information page, built from the Notion "Property Management Properties" Property DNA pages. Built at the start of Phase 1. (Ben)
- 2026-11-27 — Notion property info is imported ONCE (dry run first, reviewed by Ben), then edited in the app; Notion becomes a read-only archive. (Ben)
- 2026-11-27 — Owner Info, Homeowner Info, Revenue & Distribution and Compliance & Insurance are NOT imported for now; they stay in Notion. (Ben)
- 2026-11-27 — The Notion importer never imports door, lock, guest or admin access codes or the "Codes" pages (hard rule 3); skipped fields are listed in the import report. Closet codes and wifi go only to their restricted fields.
- 2026-11-27 — Hard rule 3 changed (Ben): ALL access codes are included in the app, imported from Notion, stored encrypted (Vault) in a per-property codes store, masked until revealed, every reveal logged. Codes stay blocked everywhere else (notes, logs, audit log, texts, stored drafts).
- 2026-11-27 — Code reveal: Owner and GMs (their properties) anytime; cleaners, maintenance and contractors only where they have a job today or tomorrow. (Ben)
- 2026-11-27 — AI agents may read access codes when a task needs it, so codes can be sent to xAI; each read is logged against the agent run. Drafts hold a code placeholder filled in only at Send. (Ben)
- 2026-11-27 — Phase 1 moves the Phase 0 cleaner_closet_code column into the encrypted codes store.
- 2026-11-27 — Phase 1 includes an "Add property" flow (Owner only by default): basics form, then a new info page pre-filled with the same sections as the Notion Property DNA template, plus an empty codes store. Can link to its OwnerRez/Cloudbeds/Mews listing; if a synced PMS listing has no matching property, the app suggests creating one. (Ben)
- 2026-11-28 — Housekeeping leads follow the field-staff rule for access codes (job today or tomorrow), since Ben's rule names only Owner and GMs as "anytime". Easy to change if leads need anytime access.
- 2026-11-28 — Rentals get one unit ("Whole home") automatically; hotels get one unit per room.
- 2026-11-28 — Reservations are a mirror written only by the sync worker; field staff can't see them (guest names) and see their jobs instead.
- 2026-11-28 — Field staff change job progress only through check-in, check-out, checklist and problem-report functions; only managers assign or edit jobs.
- 2026-11-28 — No new dependencies for notifications: Twilio and Resend are called over plain HTTPS; web push is a stub until VAPID keys and a push library are approved.
