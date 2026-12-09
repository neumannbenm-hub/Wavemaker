"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Field, Input, Notice, Textarea } from "@/components/ui";
import { Icon } from "@/components/shell/icons";
import { ProgressBar, StatePill, type WorkState } from "@/components/staff-ui";
import { addOp, listConflicts, listOps, onOutboxChange, type Op } from "@/lib/field-outbox";
import { enqueueUpload, listPending, type PendingUpload } from "@/lib/upload-queue";

export interface RoomItem { runItemId: string; section: string; label: string; requiresPhoto: boolean; checked: boolean; value: string | null; photoUrls: string[]; referenceUrl: string | null }
export interface RoomJob { id: string; propertyId: string; room: string; status: string; working: boolean; minutesWorked: number; startedAt: string | null; mine: boolean; inspection: boolean }

/**
 * One room task on a phone. Shows the server's state with the person's not-yet-sent
 * actions applied on top, so it reads the same online or offline.
 */
export function RoomTask({ job, items }: { job: RoomJob; items: RoomItem[] }) {
  const t = useTranslations("staff");
  const [ops, setOps] = useState<Op[]>([]);
  const [photos, setPhotos] = useState<PendingUpload[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // Taps show at once; the queued action catches up a moment later.
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const [localValue, setLocalValue] = useState<Record<string, string>>({});
  // Every action taken on this page (still queued or already sent) is kept, minus any the server refused,
  // so the screen never jumps back while the fresh server copy loads.
  const remember = useCallback((queued: Op[], refused: Set<string>) => {
    setOps((prev) => {
      const byId = new Map(prev.map((o) => [o.id, o]));
      for (const o of queued) byId.set(o.id, o);
      return [...byId.values()].filter((o) => o.jobId === job.id && !refused.has(o.id)).sort((a, b) => a.id.localeCompare(b.id));
    });
  }, [job.id]);
  const load = useCallback(() => {
    Promise.all([listOps(), listConflicts()]).then(([q, c]) => remember(q, new Set(c.map((x) => x.id)))).catch(() => {});
    listPending().then((all) => setPhotos(all.filter((p) => p.jobId === job.id))).catch(() => {});
  }, [job.id, remember]);
  useEffect(() => {
    Promise.all([listOps(), listConflicts()]).then(([q, c]) => remember(q, new Set(c.map((x) => x.id)))).catch(() => {});
    listPending().then((all) => setPhotos(all.filter((p) => p.jobId === job.id))).catch(() => {});
    return onOutboxChange(load);
  }, [load, job.id, remember]);

  // Apply queued actions over the last known server state.
  const view = useMemo(() => {
    let status = job.status;
    let working = job.working;
    const checked = new Map(items.map((i) => [i.runItemId, i.checked]));
    const values = new Map(items.map((i) => [i.runItemId, i.value]));
    for (const o of ops) {
      if (o.type === "start") { status = "in_progress"; working = true; }
      if (o.type === "pause") working = false;
      if (o.type === "finish") { status = "completed"; working = false; }
      if (o.type === "check") {
        checked.set(String(o.payload.runItemId), Boolean(o.payload.checked));
        if (typeof o.payload.value === "string") values.set(String(o.payload.runItemId), o.payload.value);
      }
    }
    for (const [k, v] of Object.entries(local)) checked.set(k, v);
    for (const [k, v] of Object.entries(localValue)) values.set(k, v);
    return { status, working, checked, values };
  }, [job, items, ops, local, localValue]);

  const photoCount = (id: string) => (items.find((i) => i.runItemId === id)?.photoUrls.length ?? 0) + photos.filter((p) => p.runItemId === id).length;
  const ready = items.every((i) => view.checked.get(i.runItemId) && (!i.requiresPhoto || photoCount(i.runItemId) > 0));
  const done = view.status === "completed";
  const started = view.status === "in_progress";
  const can = job.mine && !done && view.status !== "cancelled";

  async function addPhoto(item: RoomItem, file: File) {
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type === "image/heic" ? "heic" : "jpg";
    const id = crypto.randomUUID();
    await enqueueUpload({ id, path: `${job.propertyId}/jobs/${job.id}/${item.runItemId}/${id}.${ext}`, contentType: file.type || "image/jpeg", size: file.size, runItemId: item.runItemId, jobId: job.id, propertyId: job.propertyId, blob: file });
    load();
    window.dispatchEvent(new Event("online")); // nudge a send if there's signal
  }

  // Inspecting: each item is marked Pass or Fail (a fail is still "checked": it was looked at).
  const mark = (id: string, value: "pass" | "fail") => {
    setLocal((m) => ({ ...m, [id]: true }));
    setLocalValue((m) => ({ ...m, [id]: value }));
    void addOp(job.id, "check", { runItemId: id, checked: true, value });
  };
  const fails = items.filter((i) => view.values.get(i.runItemId) === "fail").length;

  const sections = [...new Set(items.map((i) => i.section))];
  const state: WorkState = done ? "done" : started ? (view.working ? "working" : "paused") : "todo";
  const statusLabel = done ? t("status_completed") : started ? (view.working ? t("status_in_progress") : t("status_paused")) : t("status_scheduled");
  const doneItems = items.filter((i) => view.checked.get(i.runItemId)).length;

  return (
    <div className="space-y-5">
      {done ? <Notice>{job.inspection ? t("inspectionDone") : t("doneMessage")}</Notice> : null}

      {items.length ? (
        <section className="rounded-brand border border-line bg-card shadow-[var(--shadow)]">
          <div className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="text-xl">{t("checklist")}</h2>
            <span className="text-sm font-semibold text-muted">{t("itemsDone", { done: doneItems, total: items.length })}</span>
          </div>
          <div className="p-3" data-testid="room-checklist">
            {sections.map((sec) => {
              const inSec = items.filter((i) => i.section === sec);
              const secDone = inSec.filter((i) => view.checked.get(i.runItemId)).length;
              return (
              <div key={sec} className="mb-2">
                {sec ? (
                  <h3 className="mb-2 mt-2 flex items-center justify-between px-1 font-body text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                    <span>{sec}</span><span className={secDone === inSec.length ? "text-good" : ""}>{secDone}/{inSec.length}</span>
                  </h3>
                ) : null}
                {inSec.map((i) => {
                  const on = Boolean(view.checked.get(i.runItemId));
                  const failed = view.values.get(i.runItemId) === "fail";
                  const waiting = photos.filter((p) => p.runItemId === i.runItemId);
                  return (
                    <div key={i.runItemId} className={`mb-2 rounded-brand border transition-colors ${on ? (failed ? "border-danger/30 bg-danger-soft/50" : "border-good/30 bg-good-soft/50") : "border-line bg-card"}`}>
                      {job.inspection ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 p-3.5" data-testid="inspect-item">
                          <span className="text-base">{i.label} {i.requiresPhoto ? <Badge tone={photoCount(i.runItemId) ? "good" : "warn"}>{t("photoRequired")}</Badge> : null}</span>
                          <span className="flex gap-2">
                            {(["pass", "fail"] as const).map((v) => {
                              const chosen = view.values.get(i.runItemId) === v && on;
                              return (
                                <button key={v} type="button" disabled={!can || !started} aria-pressed={chosen} aria-label={`${t(v)}: ${i.label}`}
                                  onClick={() => mark(i.runItemId, v)}
                                  className={`min-h-12 min-w-20 rounded-brand border px-3 text-sm font-semibold disabled:opacity-50 ${chosen ? (v === "pass" ? "border-good bg-good text-white" : "border-danger bg-danger text-white") : "border-line bg-card"}`}>
                                  {t(v)}
                                </button>
                              );
                            })}
                          </span>
                        </div>
                      ) : (
                        <label className={`flex min-h-14 cursor-pointer items-center gap-3 p-3.5 text-base ${!can || !started ? "cursor-default" : ""}`}>
                          <span className={`relative grid size-8 shrink-0 place-items-center rounded-full border-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${on ? "border-good bg-good text-white" : "border-line bg-card text-transparent"} ${!can || !started ? "opacity-60" : ""}`}>
                            <input type="checkbox" className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default" checked={on} disabled={!can || !started}
                              onChange={(e) => {
                                const value = e.target.checked;
                                setLocal((m) => ({ ...m, [i.runItemId]: value }));
                                void addOp(job.id, "check", { runItemId: i.runItemId, checked: value });
                              }} />
                            <Icon name="check" className="pointer-events-none size-5" />
                          </span>
                          <span className={on ? "text-muted line-through decoration-good/60" : ""}>{i.label}</span>
                          {i.requiresPhoto ? <Badge tone={photoCount(i.runItemId) ? "good" : "warn"} className="ml-auto shrink-0">{t("photoRequired")}</Badge> : null}
                        </label>
                      )}
                      {i.requiresPhoto || i.photoUrls.length || i.referenceUrl ? (
                        <div className="flex flex-wrap items-center gap-2 px-3.5 pb-3.5">
                          {i.referenceUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <a href={i.referenceUrl} target="_blank" rel="noopener noreferrer" title={t("reference")}><img src={i.referenceUrl} alt={t("reference")} className="h-16 w-16 rounded-brand object-cover ring-2 ring-info" /></a>
                          ) : null}
                          {i.photoUrls.map((u, n) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={n} src={u} alt="" className="h-16 w-16 rounded-brand object-cover ring-1 ring-line" />
                          ))}
                          {waiting.map((w) => <span key={w.id} className="rounded-brand bg-warn-soft px-2 py-1 text-xs text-warn">{t("waitingUpload")}</span>)}
                          {can && started ? (
                            <label className="inline-flex min-h-12 cursor-pointer items-center rounded-brand border border-dashed border-accent/50 px-4 text-sm font-semibold text-accent">
                              + {t("addPhoto")}
                              <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={t("addPhotoFor", { item: i.label })}
                                onChange={(e) => { const f = e.target.files?.[0]; if (f) void addPhoto(i, f); e.target.value = ""; }} />
                            </label>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {job.mine ? (
        <div className="space-y-3">
          <details className="group rounded-brand border border-line bg-card shadow-[var(--shadow)]" data-testid="room-problem">
            <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-danger-soft text-danger"><Icon name="alert" className="size-5" /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{t("problem")}</span><span className="block text-sm text-muted">{t("problemHint")}</span></span>
              <Icon name="chevron" className="size-5 text-muted transition-transform group-open:rotate-90" />
            </summary>
            <form className="space-y-3 border-t border-line p-4" onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void addOp(job.id, "problem", { title: String(f.get("title") ?? "").slice(0, 200), body: String(f.get("body") ?? "").slice(0, 2000), urgent: f.get("urgent") === "on" });
              e.currentTarget.reset();
              setNote(t("problemQueued"));
            }}>
              <Field label={t("problemWhat")}><Input name="title" required maxLength={200} /></Field>
              <Field label={t("problemDetails")}><Textarea name="body" rows={2} maxLength={2000} /></Field>
              <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="urgent" className="size-5" /> {t("urgent")}</label>
              <Button type="submit" size="lg" className="w-full">{t("send")}</Button>
            </form>
          </details>
          <details className="group rounded-brand border border-line bg-card shadow-[var(--shadow)]" data-testid="room-lost">
            <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-info-soft text-info"><Icon name="search" className="size-5" /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{t("lost")}</span><span className="block text-sm text-muted">{t("lostHint")}</span></span>
              <Icon name="chevron" className="size-5 text-muted transition-transform group-open:rotate-90" />
            </summary>
            <form className="space-y-3 border-t border-line p-4" onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void addOp(job.id, "lost", { description: String(f.get("description") ?? "").slice(0, 500), storage: String(f.get("storage") ?? "").slice(0, 120) });
              e.currentTarget.reset();
              setNote(t("lostQueued"));
            }}>
              <Field label={t("lostWhat")}><Input name="description" required maxLength={500} /></Field>
              <Field label={t("lostWhere")}><Input name="storage" maxLength={120} /></Field>
              <Button type="submit" size="lg" className="w-full">{t("send")}</Button>
            </form>
          </details>
        </div>
      ) : null}
      {note ? <Notice>{note}</Notice> : null}

      {/* Room left at the bottom so the last items scroll clear of the action bar. */}
      <div aria-hidden className="h-44 lg:h-36" />

      {/* The status and the main buttons stay under the thumb, just above the tabs. */}
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t border-line bg-card/95 px-4 py-3 shadow-[0_-6px_20px_-12px_rgb(0_0_0/0.35)] backdrop-blur lg:bottom-0 lg:left-64">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center gap-3">
            <span data-testid="room-task-status"><StatePill state={state}>{statusLabel}</StatePill></span>
            {job.minutesWorked ? <span className="flex items-center gap-1 text-xs text-muted"><Icon name="clock" className="size-3.5" />{t("workedMinutes", { minutes: job.minutesWorked })}</span> : null}
            {items.length ? <span className="ml-auto text-xs font-semibold text-muted">{t("itemsDone", { done: doneItems, total: items.length })}</span> : null}
          </div>
          {items.length ? <ProgressBar done={doneItems} total={items.length} className="mt-2 h-1.5" /> : null}
          {can ? (
            <div className="mt-3 flex flex-wrap gap-2" data-testid="room-task-actions">
              {!started ? <Button size="lg" className="flex-1" onClick={() => void addOp(job.id, "start")}><Icon name="play" className="size-5" />{t("start")}</Button> : null}
              {started && view.working ? <Button size="lg" variant="secondary" className="flex-1" onClick={() => void addOp(job.id, "pause")}><Icon name="pause" className="size-5" />{t("pause")}</Button> : null}
              {started && !view.working ? <Button size="lg" variant="secondary" className="flex-1" onClick={() => void addOp(job.id, "start")}><Icon name="play" className="size-5" />{t("resume")}</Button> : null}
              {started ? <Button size="lg" className="flex-[2]" disabled={!ready} onClick={() => void addOp(job.id, "finish")}><Icon name="check" className="size-5" />{job.inspection ? t("finishInspection") : t("finish")}</Button> : null}
              {started && !ready ? <p className="w-full text-xs text-muted">{job.inspection ? t("inspectBlocked") : t("finishBlocked")}</p> : null}
              {job.inspection && started && fails ? <p className="w-full text-sm font-semibold text-danger" data-testid="inspection-fails">{t("failCount", { count: fails })}</p> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
