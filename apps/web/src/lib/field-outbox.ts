"use client";
/**
 * Offline outbox for the hotel staff app. Every tap (start, pause, finish, tick,
 * problem, lost & found) is saved on the phone first, then sent in order when
 * there's signal. Each action has an id, so a resend is never applied twice.
 * Actions the server refuses (e.g. the room was reassigned) move to "conflicts"
 * and are shown to the person, in plain words.
 */
import { listPending, processQueue } from "@/lib/upload-queue";

export type OpType = "start" | "pause" | "finish" | "check" | "problem" | "lost";
export interface Op { id: string; jobId: string; type: OpType; at: string; payload: Record<string, unknown>; attempts: number }
export interface Conflict { id: string; jobId: string; type: OpType; message: string; at: string }

const DB = "bg-outbox";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("ops", { keyPath: "id" });
      req.result.createObjectStore("conflicts", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run<T>(store: "ops" | "conflicts", mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(store, mode).objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

// Ids sort by time, so ops replay in the order they were made.
const newId = () => `${Date.now().toString(36).padStart(10, "0")}-${crypto.randomUUID()}`;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
export function onOutboxChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export async function listOps(): Promise<Op[]> {
  return ((await run("ops", "readonly", (s) => s.getAll())) as Op[]).sort((a, b) => a.id.localeCompare(b.id));
}
export const listConflicts = async () => (await run("conflicts", "readonly", (s) => s.getAll())) as Conflict[];
export async function dismissConflict(id: string) { await run("conflicts", "readwrite", (s) => s.delete(id)); changed(); }

export async function addOp(jobId: string, type: OpType, payload: Record<string, unknown> = {}) {
  await run("ops", "readwrite", (s) => s.put({ id: newId(), jobId, type, at: new Date().toISOString(), payload, attempts: 0 } satisfies Op));
  changed();
  void flushOutbox();
}

let flushing = false;
/** Send queued photos, then queued actions. Returns true if anything was sent. */
export async function flushOutbox(recordPhoto?: Parameters<typeof processQueue>[0]): Promise<boolean> {
  if (flushing || !navigator.onLine) return false;
  flushing = true;
  let sent = false;
  try {
    if (recordPhoto) sent = (await processQueue(recordPhoto)) > 0;
    const photosWaiting = new Set((await listPending()).map((p) => p.jobId));
    const ops = await listOps();
    // A "finish" waits until that room's photos are uploaded (the server checks them).
    const ready: Op[] = [];
    const held = new Set<string>();
    for (const op of ops) {
      if (held.has(op.jobId)) continue;
      if (op.type === "finish" && photosWaiting.has(op.jobId)) { held.add(op.jobId); continue; }
      ready.push(op);
    }
    if (ready.length === 0) return sent;
    const res = await fetch("/api/field/sync", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ops: ready.map(({ id, jobId, type, at, payload }) => ({ id, jobId, type, at, payload })) }),
    });
    if (!res.ok) return sent;
    const { results } = (await res.json()) as { results: { id: string; ok: boolean; retry?: boolean; message?: string }[] };
    for (const r of results) {
      const op = ready.find((o) => o.id === r.id);
      if (!op) continue;
      if (r.ok || !r.retry) {
        await run("ops", "readwrite", (s) => s.delete(op.id));
        if (!r.ok) await run("conflicts", "readwrite", (s) => s.put({ id: op.id, jobId: op.jobId, type: op.type, message: r.message ?? "Not saved.", at: op.at } satisfies Conflict));
        sent = true;
      } else {
        await run("ops", "readwrite", (s) => s.put({ ...op, attempts: op.attempts + 1 }));
      }
    }
    return sent;
  } catch {
    return sent;
  } finally {
    flushing = false;
    changed();
    if (sent) window.dispatchEvent(new Event("bg-outbox-sent"));
  }
}
