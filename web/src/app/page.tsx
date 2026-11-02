import { redirect } from "next/navigation";

/** 根路径直接进档案 */
export default function Home() {
  redirect("/profile");
}
