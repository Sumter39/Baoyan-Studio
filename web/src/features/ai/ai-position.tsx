"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/** AI 中心的合法子页（位置记忆只在这几个之间跳） */
const AI_PAGES = ["model", "assign", "tools", "prompts", "stats", "usage", "archive"];

/** 挂在 ai/layout：把当前子页落盘，供再进入 /ai 时恢复 */
export function AiPageMemory() {
  const pathname = usePathname();
  useEffect(() => {
    const seg = pathname.split("/")[2];
    if (seg && AI_PAGES.includes(seg)) localStorage.setItem("ai-page", seg);
  }, [pathname]);
  return null;
}

/** /ai 入口：跳回上次所在子页（没来过则模型管理），与材料库 FolderMemory 同模式 */
export function AiEntryRedirect() {
  const router = useRouter();
  useEffect(() => {
    const last = localStorage.getItem("ai-page");
    router.replace(`/ai/${AI_PAGES.includes(last ?? "") ? last : "model"}`);
  }, [router]);
  return null;
}
