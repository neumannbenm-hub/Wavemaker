"use client";
import { useCallback, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui";
import { enqueueUpload, listPending, processQueue, type PendingUpload } from "@/lib/upload-queue";
import { recordPhoto, toggleChecklistItem } from "../../actions";

export interface ChecklistItemView {
  runItemId: string;
  section: string;
  label: string;
  requiresPhoto: boolean;
  checked: boolean;
  photoUrls: string[];
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function Checklist({ items, jobId, propertyId }: { items: ChecklistItemView[]; jobId: string; propertyId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [, start] = useTransition();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  const flush = useCallback(async () => {
    const uploaded = await processQueue(async (u) => {
      await recordPhoto({ runItemId: u.runItemId || undefined, itemId: u.itemId, jobId: u.jobId, propertyId: u.propertyId, path: u.path, contentType: u.contentType, size: u.size });
    });
    setPending((await listPending()).filter((u) => u.jobId === jobId));
    // Only refresh when something actually uploaded (refreshing offline would reload the page).
    if (uploaded > 0 && navigator.onLine) router.refresh();
  }, [jobId, router]);

  useEffect(() => {
    listPending().then((all) => setPending(all.filter((u) => u.jobId === jobId))).catch(() => {});
    const on = () => void flush();
    window.addEventListener("online", on);
    const timer = setInterval(() => void flush(), 15_000);
    return () => { window.removeEventListener("online", on); clearInterval(timer); };
  }, [flush, jobId]);

  async function addPhoto(item: ChecklistItemView, file: File) {
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type === "image/heic" ? "heic" : "jpg";
    const id = crypto.randomUUID();
    await enqueueUpload({
      id, path: `${propertyId}/jobs/${jobId}/${item.runItemId}/${id}.${ext}`,
      contentType: file.type || "image/jpeg", size: file.size, runItemId: item.runItemId, jobId, propertyId, blob: file,
    });
    setPending((await listPending()).filter((u) => u.jobId === jobId));
    await flush();
  }

  return (
    <div className="space-y-2" data-testid="checklist">
      {!online ? <p className="rounded-brand bg-warn-soft p-3 text-sm font-semibold text-warn">You&apos;re offline. Photos are saved on this phone and will upload when you&apos;re back online.</p> : null}
      {items.map((item, i) => {
        const header = i === 0 || items[i - 1]!.section !== item.section ? item.section : null;
        const waiting = pending.filter((u) => u.runItemId === item.runItemId);
        return (
          <div key={item.runItemId}>
            {header ? <h3 className="mb-1 mt-4 font-body text-xs font-semibold uppercase tracking-[0.14em] text-muted">{header}</h3> : null}
            <div className={`rounded-brand border p-3.5 transition ${item.checked ? "border-good/30 bg-good-soft/50" : "border-line bg-card"}`} data-testid={`check-item-${item.label}`}>
              <label className="flex items-start gap-3 text-base">
                <input
                  type="checkbox"
                  className="mt-0.5 h-6 w-6 shrink-0"
                  defaultChecked={item.checked}
                  onChange={(e) => start(() => toggleChecklistItem(item.runItemId, e.target.checked, jobId))}
                />
                <span>{item.label} {item.requiresPhoto ? <Badge tone={item.photoUrls.length ? "good" : "warn"}>photo required</Badge> : null}</span>
              </label>
              {item.requiresPhoto || item.photoUrls.length ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {item.photoUrls.map((u, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={u} alt={`Photo for ${item.label}`} className="h-16 w-16 rounded-brand object-cover ring-1 ring-line" />
                  ))}
                  {waiting.map((w) => (
                    <span key={w.id} className="rounded-brand bg-warn-soft px-2 py-1 text-xs text-warn">
                      {online ? "Uploading…" : "Waiting to upload (offline)"}{w.attempts > 0 ? ` · retry ${w.attempts}` : ""}
                    </span>
                  ))}
                  <label className="inline-flex min-h-10 cursor-pointer items-center rounded-brand border border-dashed border-accent/50 px-3 text-sm font-semibold text-accent">
                    + Add photo
                    <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={`Add photo for ${item.label}`}
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) void addPhoto(item, f); e.target.value = ""; }} />
                  </label>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
