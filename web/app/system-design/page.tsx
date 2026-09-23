import { redirect } from "next/navigation";

/** System Design root — same pattern as machine-coding: land on the default sheet explorer. */
export default function SystemDesignPage() {
  redirect("/system-design/sheets/arch25");
}
