/** 同名避让规则（课件并存、编辑器插图、DOCX 转换图、课件提取图共用这一条）：
 *  `讲义.pdf` → `讲义 (2).pdf` → `讲义 (3).pdf`…；名字比较忽略大小写。
 *  taken 可以是数据库已有行，也可以是本批次已经预留的名字。 */

/** 在扩展名前插入 ` (n)`；没有扩展名或以点开头的名字整体当作主名 */
export const withSerial = (name: string, n: number) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
};

export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  let n = 2;
  while (used.has(withSerial(name, n).toLowerCase())) n += 1;
  return withSerial(name, n);
}

/** 批次内的名字预留池：写入前一次性占位，同批后到的同名文件 / 插图各自拿到不冲突的名字 */
export class NamePool {
  private used = new Set<string>();

  constructor(taken: Iterable<string> = []) {
    for (const n of taken) this.used.add(n.toLowerCase());
  }

  has(name: string) {
    return this.used.has(name.toLowerCase());
  }

  /** 取一个不冲突的名字并立即占位 */
  reserve(name: string) {
    const final = uniqueName(name, this.used);
    this.used.add(final.toLowerCase());
    return final;
  }
}

/** 文件主名（去扩展名、去磁盘非法字符、限长），插图命名用 */
export const fileBaseName = (name: string, max = 24) =>
  name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, max) || "文件";

/** 落盘文件名的安全形态：去掉路径分隔符与 Windows 非法字符，限长 */
export const sanitizeDiskName = (name: string) =>
  name.replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 80) || "file";
