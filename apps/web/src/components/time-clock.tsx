import { getTranslations } from "next-intl/server";
import { localTime, minutesBetween } from "@bg/core";
import { ActionForm } from "@/components/action-form";
import { fmtDuration } from "@/components/staff-ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { clockIn, clockOut, projectClock } from "@/app/field/actions";

const TZ = "America/New_York";

/** The day clock on a phone: clock in at the start of the day, out at the end. Shown to people who use it, or while clocked in. */
export async function DayClockCard({ personId }: { personId: string }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data: open }] = await Promise.all([
    supabase.from("people").select("uses_time_clock").eq("id", personId).maybeSingle(),
    supabase.from("shifts").select("started_at").eq("person_id", personId).is("ended_at", null).is("archived_at", null).maybeSingle(),
  ]);
  if (!me?.uses_time_clock && !open) return null;
  const t = await getTranslations("staff");
  const since = open ? new Date(open.started_at) : null;
  return (
    <section data-testid="day-clock" className={`mb-5 rounded-brand border p-4 ${since ? "border-good/40 bg-good-soft" : "border-line bg-card"}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{t("clockTitle")}</p>
      {since ? (
        <>
          <p className="mt-1 text-lg font-semibold" data-testid="clock-status">{t("clockedInSince", { time: localTime(since, TZ) })}</p>
          <p className="text-sm text-muted">{t("clockedFor", { duration: fmtDuration(minutesBetween(since, new Date())) })}</p>
          <ActionForm action={clockOut} submitLabel={t("clockOut")} variant="secondary" className="mt-3" testId="clock-out" />
          <p className="mt-2 text-xs text-muted">{t("clockOutHint")}</p>
        </>
      ) : (
        <>
          <p className="mt-1 text-lg font-semibold" data-testid="clock-status">{t("clockedOut")}</p>
          <ActionForm action={clockIn} submitLabel={t("clockIn")} className="mt-3" testId="clock-in" />
        </>
      )}
    </section>
  );
}

/** The project clock on one job or work order assigned to this person (only in categories with it on). */
export async function ProjectClockCard({ personId, jobId, itemId, categoryId }: { personId: string; jobId?: string; itemId?: string; categoryId: string | null }) {
  if (!categoryId) return null;
  const supabase = await createSupabaseServerClient();
  const { data: cat } = await supabase.from("work_categories").select("project_clock").eq("id", categoryId).maybeSingle();
  if (!cat?.project_clock) return null;
  let q = supabase.from("time_entries").select("started_at, ended_at, job_id, item_id").eq("person_id", personId).is("archived_at", null);
  q = jobId ? q.eq("job_id", jobId) : q.eq("item_id", itemId!);
  const [{ data: mine }, { data: otherOpen }] = await Promise.all([
    q,
    supabase.from("time_entries").select("id, job_id, item_id").eq("person_id", personId).is("ended_at", null).is("archived_at", null),
  ]);
  const t = await getTranslations("staff");
  const now = new Date();
  const running = (mine ?? []).find((e) => !e.ended_at);
  const total = (mine ?? []).reduce((n, e) => n + minutesBetween(new Date(e.started_at), e.ended_at ? new Date(e.ended_at) : now), 0);
  const elsewhere = (otherOpen ?? []).some((e) => (jobId ? e.job_id !== jobId : e.item_id !== itemId));
  return (
    <section data-testid="project-clock" className={`mb-4 rounded-brand border p-4 ${running ? "border-accent/40 bg-info-soft" : "border-line bg-card"}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{t("projectClock")}</p>
      <p className="mt-1 text-lg font-semibold" data-testid="project-status">
        {running ? t("projectRunning", { time: localTime(new Date(running.started_at), TZ) }) : t("projectStopped")}
      </p>
      <p className="text-sm text-muted" data-testid="project-total">{t("projectTotal", { duration: fmtDuration(total) })}</p>
      <ActionForm action={projectClock} submitLabel={running ? t("projectPause") : total ? t("projectResume") : t("projectStart")}
        variant={running ? "secondary" : "primary"} className="mt-3" testId="project-clock-form">
        <input type="hidden" name={jobId ? "job_id" : "item_id"} value={jobId ?? itemId} />
        <input type="hidden" name="op" value={running ? "pause" : "start"} />
      </ActionForm>
      <p className="mt-2 text-xs text-muted">{!running && elsewhere ? t("projectOtherRunning") : t("projectHint")}</p>
    </section>
  );
}
