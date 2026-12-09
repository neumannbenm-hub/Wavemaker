import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAccess } from "@/lib/access";
import { getQueue, isQueueConfigured, QUEUES } from "@/lib/server/queue";

/** Owner-only: report the state of a test job (used by the System check page). */
export async function GET(request: NextRequest) {
  const access = await getAccess();
  if (!access?.is_owner) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = z.uuid().safeParse(request.nextUrl.searchParams.get("id"));
  if (!id.success || !isQueueConfigured()) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const job = await (await getQueue()).getJobById(QUEUES.systemTest, id.data);
  if (!job) return NextResponse.json({ state: "unknown" });
  return NextResponse.json({ state: job.state, output: job.output ?? null, completedOn: job.completedOn ?? null });
}
