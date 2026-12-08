"use client";
/**
 * Offline-tolerant photo uploads. Photos are saved on the phone first
 * (IndexedDB), then uploaded to private storage. If the phone is offline or
 * the upload fails, it retries when the connection comes back and every
 * 15 seconds while the page is open.
 */
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export interface PendingUpload {
  id: string;
  path: string;
  contentType: string;
  size: number;
  /** A checklist photo's checklist line, or "" for a photo on a problem report. */
  runItemId: string;
  /** A photo on a problem report (the report's item id). */
  itemId?: string;
  jobId: string;
  propertyId: string;
  blob: Blob;
  attempts: number;
  lastError?: string;
}

const DB = "bg-uploads";
const STORE = "uploads";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const listPending = () => tx<PendingUpload[]>("readonly", (s) => s.getAll() as IDBRequest<PendingUpload[]>);
const put = (u: PendingUpload) => tx("readwrite", (s) => s.put(u));
const remove = (id: string) => tx("readwrite", (s) => s.delete(id));

export async function enqueueUpload(u: Omit<PendingUpload, "attempts">) {
  await put({ ...u, attempts: 0 });
}

let running = false;

/** Try every pending upload once. `record` saves the attachment row on the server. */
/** Returns how many uploads finished. */
export async function processQueue(record: (u: PendingUpload) => Promise<void>): Promise<number> {
  if (running || (typeof navigator !== "undefined" && !navigator.onLine)) return 0;
  running = true;
  let done = 0;
  try {
    const supabase = createSupabaseBrowserClient();
    for (const u of await listPending()) {
      try {
        const { error } = await supabase.storage.from("attachments").upload(u.path, u.blob, { contentType: u.contentType, upsert: false });
        if (error && !/exists|duplicate/i.test(error.message)) throw error;
        await record(u);
        await remove(u.id);
        done++;
      } catch (e) {
        await put({ ...u, attempts: u.attempts + 1, lastError: e instanceof Error ? e.message : "upload failed" });
      }
    }
  } finally {
    running = false;
  }
  return done;
}
