import { Card } from "@/components/ui";
import { isQueueConfigured } from "@/lib/server/queue";
import { serverEnv } from "@/lib/server/env";
import { TestJob } from "./test-job";

export default function SystemPage() {
  const rows: [string, boolean, string][] = [
    ["Job queue (DATABASE_URL)", isQueueConfigured(), "Needed for background jobs."],
    ["AI agents (XAI_API_KEY)", serverEnv.xaiConfigured, "Phase 2. Agent panels show “not configured” until set."],
    ["Text alerts (Twilio)", serverEnv.twilioConfigured, "Phase 1. Texts go to the stub log until set."],
  ];
  return (
    <div className="space-y-4">
      <Card title="Platform keys">
        <p className="mb-3 text-sm text-[var(--muted)]">These are entered in Vercel and Railway, not here. This page only shows whether each is set.</p>
        <ul className="space-y-2 text-sm">
          {rows.map(([name, ok, note]) => (
            <li key={name}><strong>{ok ? "Set" : "Not set"}</strong> · {name} <span className="text-[var(--muted)]">{note}</span></li>
          ))}
        </ul>
      </Card>
      <Card title="Worker test">
        <TestJob />
      </Card>
    </div>
  );
}
