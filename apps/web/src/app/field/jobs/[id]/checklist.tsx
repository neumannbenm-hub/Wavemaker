"use client";
import { useCallback, useEffect, useState, useTransition } from "react";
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

export function Checklist({ items, jobId, propertyId }: { items: ChecklistItemView[]; jobId: string; propertyId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [, start] = useTransition();
  const [online, setOnline] = useState(true);

  const flush = useCallback(async () => {
    const uploaded = await processQueue(async (u) => {
      await recordPhoto({ runItemId: u.runItemId, jobId: u.jobId, propertyId: u.propertyId, path: u.path, contentType: u.contentType, size: u.size });
    });
    setPending((await listPending()).filter((u) => u.jobId === jobId));
    // Only refresh when something actually uploaded (refreshing offline would reload the page).
    if (uploaded > 0 && navigator.onLine) router.refresh();
  }, [jobId, router]);

  useEffect(() => {
    setOnline(navigator.onLine);
    listPending().then((all) => setPending(all.filter((u) => u.jobId === jobId))).catch(() => {});
    const on = () => { setOnline(true); void flush(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const timer = setInterval(() => void flush(), 15_000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(timer); };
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

  let lastSection = "";
  return (
    <div className="space-y-2" data-testid="checklist">
      {!online ? <p className="rounded-lg bg-amber-500/15 p-2 text-sm">You're offline. Photos are saved on this phone and will upload when you're back online.</p> : null}
      {items.map((item) => {
        const header = item.section !== lastSection ? item.section : null;
        lastSection = item.section;
        const waiting = pending.filter((u) => u.runItemId === item.runItemId);
        return (
          <div key={item.runItemId}>
            {header ? <h3 className="mt-3 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">{header}</h3> : null}
            <div className="rounded-lg border border-[var(--border)] p-3" data-testid={`check-item-${item.label}`}>
              <label className="flex items-start gap-3 text-base">
                <input
                  type="checkbox"
                  className="mt-1 h-6 w-6"
                  defaultChecked={item.checked}
                  onChange={(e) => start(() => toggleChecklistItem(item.runItemId, e.target.checked, jobId))}
                />
                <span>{item.label} {item.requiresPhoto ? <Badge tone={item.photoUrls.length ? "good" : "warn"}>photo required</Badge> : null}</span>
              </label>
              {item.requiresPhoto || item.photoUrls.length ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {item.photoUrls.map((u, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={u} alt={`Photo for ${item.label}`} className="h-16 w-16 rounded object-cover" />
                  ))}
                  {waiting.map((w) => (
                    <span key={w.id} className="rounded bg-amber-500/15 px-2 py-1 text-xs">
                      {online ? "Uploading…" : "Waiting to upload (offline)"}{w.attempts > 0 ? ` · retry ${w.attempts}` : ""}
                    </span>
                  ))}
                  <label className="cursor-pointer rounded-lg border border-[var(--border)] px-3 py-2 text-sm">
                    Add photo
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
