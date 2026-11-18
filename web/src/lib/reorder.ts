import { toast } from "./toast";

/**
 * 拖拽排序统一落库：POST /api/reorder 保存 { kind, ids } 新顺序。
 * 成功返回 true；失败（网络错误 / 接口 !ok）toast 提示并调 onFailRefresh
 * （乐观更新的回滚刷新，如 load / router.refresh），无则只提示。
 */
export async function reorderRows(
  kind: string,
  ids: number[],
  opts?: { onFailRefresh?: () => void },
): Promise<boolean> {
  try {
    const r = await fetch("/api/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, ids }),
    });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error ?? "保存失败");
    return true;
  } catch {
    toast.error("排序保存失败");
    opts?.onFailRefresh?.();
    return false;
  }
}
