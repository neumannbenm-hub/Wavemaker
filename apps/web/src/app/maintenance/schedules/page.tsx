import { redirect } from "next/navigation";

/** Maintenance schedules now live with every other repeating job on Recurring work. */
export default function SchedulesPage() {
  redirect("/recurring?kind=maintenance");
}
