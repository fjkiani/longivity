import { redirect } from "next/navigation";

/** Orphan route — collapsed into primary clinic dashboard. */
export default function ClinicDashboardRedirect() {
  redirect("/dashboard");
}
