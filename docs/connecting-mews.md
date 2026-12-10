# Connecting The Warren to Mews

This is the step-by-step for connecting a hotel to Mews. Do the **Go-live
checklist** in the README first (Supabase, Resend, Railway), so the app is
running and **Settings → System check → Run test job** works.

## What the connection does

- **Reads** from Mews every few minutes: the hotel, its rooms and room types,
  bookings (arrivals, departures, stays, cancellations), guest names, and each
  room's housekeeping state in Mews.
- From that, the app plans the day's room cleans and keeps the room board up to date.
- **Writes nothing** to Mews unless you turn on the Mews write switch. Even
  then, each room-status update needs a person to approve it on the room board,
  and every write is logged. The only thing it can ever write is a room's
  housekeeping state (Dirty / Clean / Inspected / Out of order / Out of service).

## What you need from Mews (two tokens)

Mews uses two tokens. Both go into the app. Never paste them into chat, email
or a file.

| Token | Who gives it to you | Notes |
|---|---|---|
| **Client token** | Mews (their integrations / partner team) | Identifies this app. Mews issues a production client token once the app has been reviewed (they call this certification). Ask them what they need from you; it's usually a short form and a demo. |
| **Access token** | The Warren's Mews admin | Lets this app see The Warren. The admin connects the integration inside Mews (Marketplace / Integrations) and Mews then shows or sends the access token. |

**You can try everything first with the Mews demo.** Mews publishes public
demo tokens in its developer docs (docs.mews.com → Connector API → Getting
started → Demo environments). Use the demo until you're happy, then swap in the
real tokens.

## Steps in the app

1. **Settings → Integrations → Mews**
   - Connection mode: **API (preferred)** → **Save mode**.
   - Paste the **Client token** and **Access token**.
   - Pick **Live hotel (production)** for The Warren, or **Mews demo (for testing)**.
   - **Save.** The tokens are encrypted straight away and can never be viewed
     again, only replaced.
2. Press **Sync now**. After a minute, refresh. You should see "Last successful
   sync" with a time, and the health badge turns green. If it says "failing",
   the message underneath says why (usually a wrong token or the wrong
   live/demo choice).
3. **Link the hotel.** The first sync lists the Mews hotel under "Listings with
   no property in the app yet":
   - If The Warren isn't in the app yet: **Create property** (the Mews link is filled in for you).
   - If it is already in the app: pick it under **or link to** and press **Link**.
4. Press **Sync now** again. The app now:
   - matches each Mews room to the room with the same number in the app, and
     adds any guest rooms that are missing (with room type and floor from Mews).
     Parking spots, meeting rooms and the like are skipped;
   - loads bookings for the planning window (60 days by default) and plans cleans.
5. Check **Hotels → The Warren → Setup**: every room should show as linked to Mews.
   Fix anything that looks off there (a room linked by hand is never changed by the sync).
6. Open the **room board** and **Today** for The Warren and compare a few rooms
   with Mews. If Mews and the app disagree about a booking, Mews is right; the
   next sync corrects the app.

## Turning on write-back (optional, later)

Only when the team trusts the board:

1. **Settings → Integrations → Mews → Turn writes on** (Owner only, logged).
2. From then on, when a room changes status on the board, the app asks for an
   **approval** before telling Mews. Approve it on the board; the result shows
   in "Recent writes to mews".
3. Turn the switch off any time; nothing is sent while it's off.

## If something goes wrong

| What you see | What it usually means |
|---|---|
| "No Mews tokens saved" | Step 1 wasn't saved. |
| "Mews … failed (401)" or "(403)" | A token is wrong, or live/demo is the wrong choice. Save the tokens again. |
| "(429)" | Mews asked the app to slow down. It waits and retries on its own. |
| Rooms not linked | The room names differ (e.g. "Room 101" vs "101"). Rename the room in the app to match Mews, or link it on the Setup page. |
| A booking shows no room | Mews hasn't assigned a room yet; it appears once Mews assigns one. |

Cloudbeds works the same way: see [connecting-cloudbeds.md](connecting-cloudbeds.md).
