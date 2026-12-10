# Connecting 27 on Park, The Windmoor and The Emery Estates to Cloudbeds

The app reads from Cloudbeds every few minutes. It **never writes** to Cloudbeds.

## What the connection does

- **Reads**: each property the key covers, its rooms and room types, bookings
  (arrivals, departures, stays, cancellations, one record per booked room) with
  the guest's name, and Cloudbeds' own clean/dirty condition for each room.
- From that, the app plans the day's cleans and keeps the room board up to date.
- **Writes nothing.** Nothing is ever sent to Cloudbeds. If write-back is wanted
  later, it will be a separate change, behind the Owner's write switch and an
  approval for each write, like Mews.

## 1. Create one API key in Cloudbeds (you, about 5 minutes)

You need to be an admin on the Cloudbeds account. Never paste the key into chat,
email or a file. It goes only into the app.

1. Log in to Cloudbeds, then **Account → Apps & Marketplace → API Credentials**.
2. **+ New Credentials**:
   - Name: `Book N Gather Operations`.
   - Category: pick the closest (for example Housekeeping).
   - Redirect URI: anything, e.g. `https://localhost` (API keys don't use it).
   - Tick **Enable for entire organization**, so one key covers all three properties.
   - **Save.** Close the window that shows a Client ID and Shared Secret; they aren't needed.
3. In the API Credentials table, scroll right to the **API Key** column and click **Create**
   on the new row.
4. Tick only these permissions: **read:hotel**, **read:room**, **read:reservation**,
   **read:housekeeping**. Then **Create**.
5. Choose the properties: **27 on Park**, **The Windmoor** and **The Emery Estates**.
6. Log in again when asked and approve. Cloudbeds shows the key (it starts with
   `cbat_`) **only once**. Copy it straight into your password manager.

The key keeps working as long as it's used at least once every 30 days, which the
app does automatically.

## 2. In the app (Owner)

1. **Settings → Integrations → Cloudbeds**: connection mode **API (preferred)** → **Save mode**.
2. Paste the key → **Save**. It's encrypted straight away and can't be viewed again, only replaced.
3. **Sync now.** After a minute, refresh: the health line should say
   "Connected to Cloudbeds: 27 on Park, The Windmoor, The Emery Estates".
4. Each property appears under **Listings with no property in the app yet**. For each one:
   **Create property** (choose **Hotel** if it has rooms the team cleans one by one), or
   **link** it to a property that's already in the app.
5. **Sync now** again. Rooms link by room name, and any missing rooms are added with their
   room type. Virtual rooms aren't treated as rooms to clean. Bookings for the next 60 days
   load, and cleans are planned.
6. Check **Hotels → (property) → Setup**: every room should show as linked to Cloudbeds.

If Cloudbeds and the app disagree about a booking, Cloudbeds is right. The next sync corrects the app.

## If something goes wrong

| What you see | What it usually means |
|---|---|
| "No Cloudbeds API key saved" | Step 2.2 wasn't saved. |
| "(401)" or "access_denied" | The key is wrong, was deleted, or was regenerated. Create a new one and save it. |
| "(403)" or a message about permissions | The key is missing one of the four read permissions. Delete it in Cloudbeds and create it again with all four. |
| "Connected, but the key can't see any property" | The key wasn't given the properties in step 1.5. |
| "User who approved this connection is not active anymore" | The Cloudbeds user who created the key was deactivated. A current admin creates a new key. |
| "(429)" | Cloudbeds asked the app to slow down. It waits and retries on its own. |
| Rooms not linked | The room names differ. Rename the room in the app to match Cloudbeds, or link it on the Setup page. |
| A booking shows no room | Cloudbeds hasn't assigned a room yet. It appears once one is assigned. |
