import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkAssignment, type Conflict, type SchedJob } from "@bg/core";
import type { Database } from "@bg/db";
import { queueAlert } from "./alerts";
import { requestDecision } from "./decisions";

type Db = SupabaseClient<Database>;

async function settingsFor(supabase: Db) {
  const { data } = await supabase.from("settings").select("key, value").in("key", [
    "scheduling.travel_buffer_minutes", "scheduling.travel_speed_mph", "scheduling.road_factor",
  ]);
  const get = (k: string, d: number) => Number((data ?? []).find((r) => r.key === k)?.value ?? d);
  return {
    travelBufferMinutes: get("scheduling.travel_buffer_minutes", 15),
    travelSpeedMph: get("scheduling.travel_speed_mph", 35),
    roadFactor: get("scheduling.road_factor", 1.3),
  };
}

/** A job's category can require a skill (e.g. Cleaning → "cleaning"). */
function categorySkill(c: { skill: string | null } | { skill: string | null }[] | null): string[] {
  const one = Array.isArray(c) ? c[0] : c;
  return one?.skill ? [one.skill] : [];
}

/** Run every live check for putting `personId` on `jobId`. */
export async function previewAssignment(supabase: Db, jobId: string, personId: string, scheduledStart?: string | null): Promise<{ conflicts: Conflict[]; personName: string }> {
  const { data: job } = await supabase
    .from("jobs")
    .select("id, title, kind, window_start, window_end, scheduled_start, estimated_minutes, required_skills, work_categories(skill), properties(name, latitude, longitude, timezone)")
    .eq("id", jobId)
    .single();
  const { data: person } = await supabase.from("people").select("id, full_name, skills").eq("id", personId).single();
  if (!job || !person) throw new Error("Job or person not found.");
  const prop = Array.isArray(job.properties) ? job.properties[0] : job.properties;
  const start = new Date(scheduledStart ?? job.scheduled_start ?? job.window_start);
  const sched: SchedJob = {
    id: job.id, title: job.title || job.kind, propertyName: prop?.name ?? "",
    start, minutes: job.estimated_minutes, windowStart: new Date(job.window_start), windowEnd: new Date(job.window_end),
    location: prop?.latitude != null && prop?.longitude != null ? { lat: Number(prop.latitude), lng: Number(prop.longitude) } : null,
    requiredSkills: [...new Set([...(job.required_skills ?? []), ...categorySkill(job.work_categories)])], timezone: prop?.timezone ?? "America/New_York",
  };
  const from = new Date(start.getTime() - 24 * 3600_000).toISOString();
  const to = new Date(start.getTime() + 48 * 3600_000).toISOString();
  const [{ data: busy }, { data: rules }, { data: off }] = await Promise.all([
    supabase.rpc("person_busy", { p_person: personId, p_from: from, p_to: to }),
    supabase.from("availability_rules").select("weekday, start_time, end_time, effective_from, effective_to").eq("person_id", personId).is("archived_at", null),
    supabase.from("time_off").select("starts_at, ends_at, status").eq("person_id", personId).is("archived_at", null).lt("starts_at", to).gt("ends_at", from),
  ]);
  const others: SchedJob[] = (busy ?? []).map((b) => ({
    id: b.job_id, title: b.title, propertyName: b.property_name, start: new Date(b.starts_at), minutes: b.minutes,
    windowStart: new Date(b.starts_at), windowEnd: new Date(b.starts_at), requiredSkills: [], timezone: b.timezone,
    location: b.latitude != null && b.longitude != null ? { lat: Number(b.latitude), lng: Number(b.longitude) } : null,
  }));
  const conflicts = checkAssignment(
    sched,
    { id: person.id, name: person.full_name, skills: person.skills ?? [] },
    others,
    (rules ?? []).map((r) => ({ weekday: r.weekday, start: r.start_time, end: r.end_time, effectiveFrom: r.effective_from, effectiveTo: r.effective_to })),
    (off ?? []).map((t) => ({ start: new Date(t.starts_at), end: new Date(t.ends_at), status: t.status as "approved" })),
    await settingsFor(supabase),
  );
  return { conflicts, personName: person.full_name };
}

/**
 * Assign a job. With conflicts and no `force`, nothing changes and the
 * conflicts come back for the manager to see. With `force`, the job is
 * assigned and a conflict decision is raised on the job itself.
 */
export async function assignJob(
  supabase: Db,
  jobId: string,
  personId: string,
  opts: { force?: boolean; raiseDecision?: boolean; scheduledStart?: string | null } = {},
): Promise<{ assigned: boolean; conflicts: Conflict[] }> {
  const { conflicts, personName } = await previewAssignment(supabase, jobId, personId, opts.scheduledStart);
  if (conflicts.length > 0 && !opts.force) return { assigned: false, conflicts };

  const patch: Database["public"]["Tables"]["jobs"]["Update"] = { assignee_person_id: personId, status: "scheduled" };
  if (opts.scheduledStart !== undefined) patch.scheduled_start = opts.scheduledStart;
  const { data, error } = await supabase.from("jobs").update(patch).eq("id", jobId).select("id, title, property_id, window_start").single();
  if (error || !data) throw new Error("Could not assign the job (only managers at this property can).");

  await queueAlert({ personId, alertType: "job_assigned", title: `New job: ${data.title}`.slice(0, 120), linkPath: `/jobs/${jobId}` });

  if (conflicts.length > 0 && opts.raiseDecision !== false) {
    const due = new Date(Math.min(new Date(data.window_start).getTime(), Date.now() + 24 * 3600_000));
    await requestDecision(supabase, {
      kind: "schedule_conflict",
      title: `Schedule conflict: ${personName} on ${data.title}`,
      context: conflicts.map((c) => `- ${c.message}`).join("\n"),
      recommendation: conflicts.some((c) => c.severity === "block") ? "Reassign this job or move the other one." : "Probably fine, but check the timing.",
      options: [
        { id: "keep", label: "Keep as assigned", type: "approve" },
        { id: "unassign", label: "Unassign", type: "reject" },
      ],
      homeEntityType: "job",
      homeEntityId: jobId,
      propertyId: data.property_id,
      urgency: conflicts.some((c) => c.severity === "block") ? "high" : "normal",
      dueAt: due,
      dedupeKey: `schedule_conflict:${jobId}:${personId}`,
      linked: [{ type: "person", id: personId, label: personName }, ...conflicts.filter((c) => c.otherJobId).map((c) => ({ type: "job", id: c.otherJobId! }))],
    });
  }
  return { assigned: true, conflicts };
}
