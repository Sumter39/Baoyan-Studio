/** Profile 的两张 JSON 行表（family / studyWork）：行类型、字段表、解析与落库收窄（前后端共用纯函数） */

export type FamilyRow = { name: string; relation: string; phone: string; address: string };
export type StudyWorkRow = { start: string; end: string; org: string; role: string };

export const FAMILY_FIELDS = ["name", "relation", "phone", "address"] as const;
export const STUDY_WORK_FIELDS = ["start", "end", "org", "role"] as const;

/** 解析 JSON 行数组：字段逐个 String 收窄，坏数据 / 非数组一律返回空表 */
export function parseRows<T extends Record<string, string>>(
  raw: string,
  fields: readonly (keyof T & string)[],
): T[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => {
    const row: Record<string, string> = {};
    for (const f of fields) {
      row[f] = String((item as Record<string, unknown> | null)?.[f] ?? "");
    }
    return row as T;
  });
}

/** 落库前收窄：逐字段 trim，丢弃整行为空的记录，返回重新序列化的 JSON */
export function stringifyRows(raw: string, fields: readonly string[]): string {
  const rows = parseRows<Record<string, string>>(raw, fields).map((row) => {
    const trimmed: Record<string, string> = {};
    for (const f of fields) trimmed[f] = row[f].trim();
    return trimmed;
  });
  return JSON.stringify(rows.filter((row) => fields.some((f) => row[f])));
}
