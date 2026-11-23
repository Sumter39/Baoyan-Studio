import { FOLDERS } from "@/lib/files/folders";

/** 材料库 Material 的展示行类型：材料选择器、邮件附件、文书素材三方共用。 */

export type MaterialFile = { id: number; name: string; category: string; ext: string; size: number };

/** 材料库展示顺序：分类按文件夹清单的位次（未收录分类兜底在最后），组按组内源行
 *  sortOrder（同值按源行 id），派生行跟在本组源行之后；无组行落在自身 (sortOrder, id)。
 *  与材料库页文件夹内卡片排序同规则（features/materials/folder/index.tsx 的 srcOrder/srcId），
 *  供一切「从材料库选」的清单复用——选择器顺序必须和材料库展示一致（用户定稿）。 */
export function sortByLibraryOrder<
  T extends { id: number; category: string; group?: string | null; kind?: string; sortOrder: number },
>(rows: T[]): T[] {
  // 组 → 组内源行的 (sortOrder, id)：组排序只看源行，派生行重建不影响组位置
  const srcOf = new Map<string, { sortOrder: number; id: number }>();
  for (const r of rows) {
    if (r.group && r.kind === "source") {
      const k = `${r.category}::${r.group}`;
      const cur = srcOf.get(k);
      if (!cur || r.id < cur.id) srcOf.set(k, { sortOrder: r.sortOrder, id: r.id });
    }
  }
  const rank = (category: string) => {
    const i = FOLDERS.findIndex((f) => f.name === category || f.legacy.includes(category));
    return i === -1 ? FOLDERS.length : i;
  };
  const key = (r: T): number[] => {
    const g = r.group && srcOf.get(`${r.category}::${r.group}`);
    return [
      rank(r.category),
      g ? g.sortOrder : r.sortOrder,
      g ? g.id : r.id,
      r.kind === "source" ? 0 : 1,
      r.id,
    ];
  };
  return [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
}
