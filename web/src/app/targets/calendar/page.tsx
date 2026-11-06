import { redirect } from "next/navigation";

/** 截止日历已并入院校总览，旧链接回落（纯跳转，不要加 instant/connection） */
export default function CalendarPage() {
  redirect("/targets");
}
