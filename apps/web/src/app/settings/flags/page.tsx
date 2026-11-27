import { Badge, Button, Card } from "@/components/ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { setFlag } from "../actions";

export default async function FlagsPage() {
  const supabase = await createSupabaseServerClient();
  const { data: flags } = await supabase.from("feature_flags").select("id, key, enabled, description").order("key");
  return (
    <Card title="Feature switches">
      <ul className="divide-y divide-[var(--border)]">
        {(flags ?? []).map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="font-mono text-sm">{f.key}</p>
              <p className="text-sm text-[var(--muted)]">{f.description}</p>
            </div>
            <form action={setFlag} className="flex items-center gap-2">
              <input type="hidden" name="id" value={f.id} />
              <input type="hidden" name="enabled" value={f.enabled ? "false" : "true"} />
              {f.enabled ? <Badge tone="good">On</Badge> : <Badge>Off</Badge>}
              <Button type="submit" variant="secondary">{f.enabled ? "Turn off" : "Turn on"}</Button>
            </form>
          </li>
        ))}
      </ul>
    </Card>
  );
}
