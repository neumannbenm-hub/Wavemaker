import { Badge, type Tone } from "@/components/ui";

export const CLAIM_TONE: Record<string, Tone> = {
  draft: "neutral", ready: "warn", approved: "info", filed: "violet", paid: "good", denied: "bad", closed: "neutral", cancelled: "neutral",
};
export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Days left to file, as a badge (red when 3 days or fewer). */
export function deadlineBadge(deadline: string | null) {
  if (!deadline) return <Badge>no deadline set</Badge>;
  const today = new Date().toISOString().slice(0, 10);
  const days = Math.round((Date.parse(`${deadline}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400_000);
  if (days < 0) return <Badge tone="bad">deadline passed</Badge>;
  return <Badge tone={days <= 3 ? "bad" : days <= 7 ? "warn" : "neutral"}>{days === 0 ? "due today" : `${days} days to file`}</Badge>;
}
