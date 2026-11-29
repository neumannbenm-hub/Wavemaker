import type { Tone } from "@/components/ui";

export const PRIORITY_TONE: Record<string, Tone> = { low: "neutral", normal: "info", high: "warn", urgent: "bad" };
export const TICKET_STATUS_TONE: Record<string, Tone> = { open: "warn", in_progress: "violet", waiting: "info", done: "good", cancelled: "neutral" };
