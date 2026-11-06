import { redirect } from "next/navigation";

/** 根路径直接进档案（纯跳转，保持 307，不要加 instant/connection 否则会退化成 meta refresh） */
export default function Home() {
  redirect("/profile");
}
