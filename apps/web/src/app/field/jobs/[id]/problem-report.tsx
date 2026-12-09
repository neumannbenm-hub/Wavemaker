"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, Field, Input, Textarea } from "@/components/ui";
import { enqueueUpload, listPending, processQueue, type PendingUpload } from "@/lib/upload-queue";
import { recordPhoto, reportProblem } from "../../actions";

export type ProblemKind = "broken" | "damaged" | "missing" | "other";
export interface ReportedProblem { id: string; kind: ProblemKind; title: string; urgent: boolean; photoUrls: string[] }

const KINDS: ProblemKind[] = ["broken", "damaged", "missing", "other"];
const KIND_KEY = { broken: "kindBroken", damaged: "kindDamaged", missing: "kindMissing", other: "kindOther" } as const;
const ERR_KEY = { describe: "problemErrDescribe", code: "problemErrCode", failed: "problemErrFailed" } as const;
const MAX_PHOTOS = 10;

const extFor = (type: string) => (type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/heic" ? "heic" : "jpg");

/**
 * Report something broken, damaged or missing at the property during a job, with details and photos.
 * The report is sent first; its photos are saved on the phone and uploaded (and retried) afterwards.
 */
export function ProblemReport({ jobId, propertyId, reported }: { jobId: string; propertyId: string; reported: ReportedProblem[] }) {
  const t = useTranslations("staff");
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<ProblemKind>("broken");
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [waiting, setWaiting] = useState<PendingUpload[]>([]);
  const [note, setNote] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [sending, start] = useTransition();

  const refreshWaiting = useCallback(async () => {
    setWaiting((await listPending()).filter((u) => u.jobId === jobId && u.itemId));
  }, [jobId]);

  const flush = useCallback(async () => {
    const done = await processQueue(async (u) => {
      await recordPhoto({ runItemId: u.runItemId || undefined, itemId: u.itemId, jobId: u.jobId, propertyId: u.propertyId, path: u.path, contentType: u.contentType, size: u.size });
    });
    await refreshWaiting();
    if (done > 0 && navigator.onLine) router.refresh();
  }, [refreshWaiting, router]);

  useEffect(() => {
    listPending().then((all) => setWaiting(all.filter((u) => u.jobId === jobId && u.itemId))).catch(() => {});
    const on = () => void flush();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [flush, jobId]);

  // Free the preview images when they're no longer shown.
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), [photos]);

  function addFiles(files: FileList | null) {
    if (!files) return;
    const add = [...files].filter((f) => f.type.startsWith("image/")).slice(0, MAX_PHOTOS - photos.length);
    setPhotos((prev) => [...prev, ...add.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
  }

  function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    fd.set("kind", kind);
    setNote(null);
    start(async () => {
      let res;
      try {
        res = await reportProblem(fd);
      } catch {
        res = { status: "error" as const, message: "failed" };
      }
      if (res.status !== "ok" || !res.itemId) {
        setNote({ tone: "bad", text: t(ERR_KEY[res.message as keyof typeof ERR_KEY] ?? "problemErrFailed") });
        return;
      }
      const count = photos.length;
      for (const { file } of photos) {
        const id = crypto.randomUUID();
        const contentType = ["image/png", "image/webp", "image/heic"].includes(file.type) ? file.type : "image/jpeg";
        await enqueueUpload({
          id, path: `${propertyId}/items/${res.itemId}/${id}.${extFor(file.type)}`, contentType, size: file.size,
          runItemId: "", itemId: res.itemId, jobId, propertyId, blob: file,
        });
      }
      form.reset();
      setKind("broken");
      setPhotos([]);
      const sent = t(res.message === "urgent" ? "problemSentUrgent" : "problemSent");
      setNote({ tone: "good", text: count ? `${sent} ${t("problemPhotosUploading", { count })}` : sent });
      await refreshWaiting();
      await flush();
      router.refresh();
    });
  }

  return (
    <Card title={t("problem")} description={t("problemHintHouse")} testId="problem-card">
      <form ref={formRef} className="space-y-3" data-testid="problem-form" onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }}>
        <input type="hidden" name="job_id" value={jobId} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">{t("problemKind")}</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={`min-h-11 rounded-brand border px-3 text-[15px] font-semibold transition ${kind === k ? "border-accent bg-accent text-accent-fg" : "border-line bg-card text-fg"}`}>
                {t(KIND_KEY[k])}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label={t("problemWhat")}><Input name="title" required minLength={3} maxLength={200} placeholder={t("problemWhatPlaceholder")} /></Field>
        <Field label={t("problemDetails")}><Textarea name="body" rows={3} maxLength={4000} /></Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t("problemPhotos")}</p>
          <div className="flex flex-wrap items-center gap-2" data-testid="problem-photos">
            {photos.map((p, i) => (
              <div key={p.url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="h-16 w-16 rounded-brand border border-line object-cover" />
                <button type="button" aria-label={t("problemRemovePhoto", { n: i + 1 })} onClick={() => setPhotos((prev) => prev.filter((x) => x !== p))}
                  className="absolute -right-2 -top-2 h-6 w-6 rounded-full border border-line bg-card text-xs font-bold">×</button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS ? (
              <label className="inline-flex min-h-11 cursor-pointer items-center rounded-brand border border-dashed border-line bg-card px-4 text-sm font-semibold text-accent">
                + {t("problemAddPhotos")}
                <input type="file" accept="image/*" multiple className="sr-only" aria-label={t("problemAddPhotos")}
                  onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              </label>
            ) : null}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="urgent" value="yes" className="h-5 w-5" /> {t("problemUrgentManager")}</label>
        <Button type="submit" size="lg" disabled={sending} className="w-full">{sending ? t("problemSending") : t("problemSend")}</Button>
        {note ? <p role="status" className={`text-sm font-semibold ${note.tone === "good" ? "text-good" : "text-danger"}`}>{note.text}</p> : null}
      </form>

      {reported.length ? (
        <div className="mt-5 border-t border-line pt-4" data-testid="problems-reported">
          <h3 className="mb-2 text-sm font-semibold">{t("problemReported")}</h3>
          <ul className="space-y-3">
            {reported.map((r) => {
              const pending = waiting.filter((u) => u.itemId === r.id).length;
              return (
                <li key={r.id} data-testid="problem-reported">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={r.kind === "other" ? "info" : "warn"}>{t(KIND_KEY[r.kind])}</Badge>
                    {r.urgent ? <Badge tone="bad">{t("problemUrgentBadge")}</Badge> : null}
                    <span className="font-semibold">{r.title}</span>
                  </div>
                  {r.photoUrls.length || pending ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {r.photoUrls.map((u, i) => (
                        <a key={i} href={u} target="_blank" rel="noopener noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={u} alt="" className="h-14 w-14 rounded-brand border border-line object-cover" data-testid="problem-photo" />
                        </a>
                      ))}
                      {pending ? <span className="rounded-brand bg-warn-soft px-2 py-1 text-xs text-warn">{t("problemWaiting", { count: pending })}</span> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
