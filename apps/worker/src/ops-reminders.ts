/**
 * Daily reminders (alerts carry a title and a link only):
 *  - vendor documents (insurance, licenses…) expiring soon → the Owner, once per document;
 *  - unfiled damage claims close to their deadline → the Owner, once per claim per day.
 */
import type { AlertJob, Logger } from "@bg/core";
import { getSetting, type Sql } from "./db";

export async function sweepOpsReminders(sql: Sql, log: Logger, alert: (a: AlertJob) => Promise<void>) {
  const [owner] = await sql<{ id: string | null }>(`select app.default_owner_person() as id`);
  if (!owner?.id) return { vendorDocs: 0, claims: 0 };
  const docDays = Number(await getSetting(sql, "vendors.remind_days_before_expiry", 30));
  const claimDays = Number(await getSetting(sql, "claims.remind_days_before", 3));

  const docs = await sql<{ id: string; title: string; vendor_id: string; vendor: string; expires_on: string }>(
    `update public.vendor_documents d set reminded_at = now()
     from public.vendors v
     where v.id = d.vendor_id and d.archived_at is null and v.archived_at is null and d.reminded_at is null
       and d.expires_on is not null and d.expires_on <= current_date + $1::int
     returning d.id, d.title, d.vendor_id, v.name as vendor, d.expires_on::text`, [docDays]);
  for (const d of docs) {
    await alert({ personId: owner.id, alertType: "vendor_document_expiring", title: `${d.vendor}: ${d.title} expires ${d.expires_on}`.slice(0, 120), linkPath: `/vendors/${d.vendor_id}` });
  }

  const claims = await sql<{ id: string; title: string; deadline_on: string }>(
    `select c.id, c.title, c.deadline_on::text from public.claims c
     where c.archived_at is null and c.status in ('draft', 'ready', 'approved') and c.deadline_on is not null
       and c.deadline_on <= current_date + $1::int and c.deadline_on >= current_date
       and not exists (select 1 from public.notifications n where n.alert_type = 'claim_deadline' and n.link_path = '/claims/' || c.id
                        and n.created_at > now() - interval '20 hours')`, [claimDays]);
  for (const c of claims) {
    await alert({ personId: owner.id, alertType: "claim_deadline", title: `Claim deadline ${c.deadline_on}: ${c.title}`.slice(0, 120), linkPath: `/claims/${c.id}` });
  }
  log.info({ vendorDocs: docs.length, claims: claims.length }, "ops reminders sent");
  return { vendorDocs: docs.length, claims: claims.length };
}
