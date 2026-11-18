import type { ReactNode } from "react";
import { AiPageMemory } from "@/features/ai/ai-position";

/** AI 中心布局：只挂位置记忆（无 UI），子页结构不受影响 */
export default function AiLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AiPageMemory />
      {children}
    </>
  );
}
