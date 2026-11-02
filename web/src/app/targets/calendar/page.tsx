import { redirect } from "next/navigation";

/** 截止日历已并入院校总览，旧链接回落到总览 */
export default function CalendarPage() {
  redirect("/targets");
}
