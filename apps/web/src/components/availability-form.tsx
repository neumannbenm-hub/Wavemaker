import { ActionForm } from "@/components/action-form";
import { saveAvailability } from "@/app/people/actions";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function AvailabilityForm({ personId, rules }: { personId: string; rules: { weekday: number; start_time: string; end_time: string }[] }) {
  return (
    <ActionForm action={saveAvailability} testId="availability-form">
      <input type="hidden" name="person_id" value={personId} />
      <div className="space-y-1 text-sm">
        {DAYS.map((name, d) => {
          const r = rules.find((x) => x.weekday === d);
          return (
            <div key={d} className="flex flex-wrap items-center gap-2">
              <label className="flex w-32 items-center gap-2"><input type="checkbox" name={`on_${d}`} defaultChecked={Boolean(r)} /> {name}</label>
              <input type="time" name={`start_${d}`} defaultValue={r?.start_time.slice(0, 5) ?? "08:00"} aria-label={`${name} start`} className="rounded border border-[var(--border)] bg-transparent px-1" />
              <span>to</span>
              <input type="time" name={`end_${d}`} defaultValue={r?.end_time.slice(0, 5) ?? "17:00"} aria-label={`${name} end`} className="rounded border border-[var(--border)] bg-transparent px-1" />
            </div>
          );
        })}
      </div>
    </ActionForm>
  );
}
