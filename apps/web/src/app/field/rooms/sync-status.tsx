"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { dismissConflict, flushOutbox, listConflicts, listOps, onOutboxChange, type Conflict } from "@/lib/field-outbox";
import { recordPhoto } from "../actions";

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
}

/** Shows whether everything is saved, sends queued changes when there's signal, and lists anything refused. */
export function SyncStatus({ className = "mb-4" }: { className?: string }) {
  const t = useTranslations("staff");
  const router = useRouter();
  const [waiting, setWaiting] = useState(0);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const refresh = useCallback(() => {
    listOps().then((o) => setWaiting(o.length)).catch(() => {});
    listConflicts().then(setConflicts).catch(() => {});
  }, []);
  const flush = useCallback(async () => {
    const sent = await flushOutbox(async (u) => {
      await recordPhoto({ runItemId: u.runItemId || undefined, itemId: u.itemId, jobId: u.jobId, propertyId: u.propertyId, path: u.path, contentType: u.contentType, size: u.size });
    });
    refresh();
    if (sent && navigator.onLine) router.refresh();
  }, [refresh, router]);
  useEffect(() => {
    listOps().then((o) => setWaiting(o.length)).catch(() => {});
    listConflicts().then(setConflicts).catch(() => {});
    const off = onOutboxChange(refresh);
    const on = () => void flush();
    // Actions sent from anywhere on the page (e.g. right after a tap): show the server's new state.
    const sentElsewhere = () => { if (navigator.onLine) router.refresh(); };
    window.addEventListener("bg-outbox-sent", sentElsewhere);
    window.addEventListener("online", on);
    const timer = setInterval(on, 10_000);
    const first = setTimeout(on, 0);
    return () => { off(); window.removeEventListener("online", on); window.removeEventListener("bg-outbox-sent", sentElsewhere); clearInterval(timer); clearTimeout(first); };
  }, [flush, refresh, router]);

  return (
    <div className={`space-y-2 ${className}`} data-testid="sync-status">
      {!online ? <p className="rounded-brand bg-warn-soft p-3 text-sm font-semibold text-warn" role="status">{t("offline")}</p> : null}
      <p className="text-xs font-semibold text-muted" data-testid="sync-count" data-waiting={waiting}>
        {waiting ? t("waiting", { count: waiting }) : t("allSaved")}
      </p>
      {conflicts.length ? (
        <div role="alert" className="rounded-brand border border-danger/40 bg-danger-soft p-3 text-sm" data-testid="sync-conflicts">
          <p className="mb-1 font-semibold text-danger">{t("conflictsTitle")}</p>
          <ul className="space-y-1">
            {conflicts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span>{c.message}</span>
                <Button size="sm" variant="secondary" onClick={() => void dismissConflict(c.id).then(refresh)}>{t("dismiss")}</Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
