/** Health check for the host (Railway). Says only that the website is running; no data. */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ok: true });
}
