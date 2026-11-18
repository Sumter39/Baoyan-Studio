"use client";

import { useEffect, useRef, useState } from "react";
import { TrashIcon } from "@/features/profile/trash-icon";
import { PopConfirm } from "@/components/ui/popconfirm";
import { YMBoxes } from "@/components/award-exp-rows";
import { type FamilyRow, type StudyWorkRow } from "@/lib/profile-rows";

type Column<T> = {
  key: keyof T & string;
  label: string;
  headerClass?: string;
  numeric?: boolean;
  /** 年月复合输入（框/框），存储格式 YYYY-M */
  ym?: boolean;
};

/** 拼接 年-月，空段自动略过 */
const joinYM = (a: string, b: string) => [a, b].filter(Boolean).join("-");

const CELL =
  "h-9 w-full rounded-md border border-border-subtle bg-transparent px-2 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";

const ROW_DEL_BTN =
  "group flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:pointer-events-none disabled:opacity-40";

/**
 * 行内编辑表格：整表序列化为 JSON 写入 hidden input，跟随表单自动保存。
 * 自身不提交，rows 变化后回调 onChange 交给外层防抖。
 */
function EditableTable<T extends Record<string, string>>({
  name,
  columns,
  blank,
  defaultValue,
  emptyText,
  addText,
  onChange,
}: {
  name: string;
  columns: Column<T>[];
  blank: T;
  defaultValue: T[];
  emptyText: string;
  addText: string;
  onChange: () => void;
}) {
  const [rows, setRows] = useState<T[]>(defaultValue);
  // 用引用比较识别真实编辑：StrictMode 下 effect 双执行，ref 布尔守卫会把第二次 mount 误判成编辑
  const prevRows = useRef<T[]>(defaultValue);

  // 删除先播 160ms 退场再真正移除；期间锁住其它删除钮，避免索引错位
  const [removing, setRemoving] = useState<number | null>(null);
  const removeTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (removeTimer.current !== null) window.clearTimeout(removeTimer.current);
    },
    [],
  );

  const removeRow = (i: number) => {
    if (removing !== null) return;
    setRemoving(i);
    removeTimer.current = window.setTimeout(() => {
      setRows((prev) => prev.filter((_, idx) => idx !== i));
      setRemoving(null);
      removeTimer.current = null;
    }, 160);
  };

  useEffect(() => {
    if (prevRows.current === rows) return;
    prevRows.current = rows;
    onChange();
    // onChange 每次渲染都是新引用，故意不进依赖，只跟随 rows 变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const patch = (i: number, key: string, value: string) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(rows)} />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-border-subtle bg-neutral-50/60 text-left text-xs text-neutral-500">
              {columns.map((c) => (
                <th key={c.key} className={`${c.headerClass ?? ""} py-2 pl-[13px] pr-1 font-medium`}>
                  {c.label}
                </th>
              ))}
              <th className="w-14 px-1 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-6 text-center text-xs text-neutral-400">
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row, i) => {
                // 任一字段有值（含日期）就必须确认，空行直接删
                const filled = columns.some((c) => row[c.key]?.trim());
                return (
                <tr
                  key={i}
                  className={`border-b border-border-subtle last:border-0 ${
                    removing === i ? "row-leaving" : ""
                  }`}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={c.ym ? "py-1 pl-1 pr-4" : "px-1 py-1"}>
                      {c.ym ? (
                        <YMBoxes
                          fill
                          y={row[c.key].split("-")[0]}
                          m={row[c.key].split("-")[1] ?? ""}
                          onY={(v) => patch(i, c.key, joinYM(v, row[c.key].split("-")[1] ?? ""))}
                          onM={(v) => patch(i, c.key, joinYM(row[c.key].split("-")[0], v))}
                        />
                      ) : (
                        <input
                          value={row[c.key]}
                          placeholder={c.label}
                          autoComplete="off"
                          inputMode={c.numeric ? "numeric" : undefined}
                          onChange={(e) => patch(i, c.key, e.target.value)}
                          className={CELL}
                        />
                      )}
                    </td>
                  ))}
                  <td className="px-1 py-1">
                    <div className="flex justify-center">
                      {removing !== null ? (
                        <button
                          type="button"
                          disabled
                          aria-label="删除这一行"
                          className={ROW_DEL_BTN}
                        >
                          <TrashIcon size={13} />
                        </button>
                      ) : filled ? (
                        <PopConfirm
                          title="删除内容无法恢复"
                          side={i === rows.length - 1 ? "top" : "bottom"}
                          onConfirm={() => removeRow(i)}
                          triggerTitle="删除这一行"
                          triggerClass={ROW_DEL_BTN}
                        >
                          <TrashIcon size={13} className="transition-transform duration-200 ease-out group-active:scale-90" />
                        </PopConfirm>
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeRow(i)}
                          aria-label="删除这一行"
                          className={ROW_DEL_BTN}
                        >
                          <TrashIcon size={13} className="transition-transform duration-200 ease-out group-active:scale-90" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border-subtle px-3 py-2">
        <button
          type="button"
          onClick={() => setRows((prev) => [...prev, { ...blank }])}
          className="rounded-md px-2 py-1 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-content-emphasis"
        >
          {addText}
        </button>
      </div>
    </div>
  );
}

const FAMILY_COLUMNS: Column<FamilyRow>[] = [
  { key: "name", label: "姓名", headerClass: "w-32" },
  { key: "relation", label: "关系", headerClass: "w-32" },
  { key: "phone", label: "电话", headerClass: "w-40", numeric: true },
  { key: "address", label: "地址" },
];

/** 家庭成员：整表存 Profile.family */
export function FamilyEditor({ defaultValue, onChange }: { defaultValue: FamilyRow[]; onChange: () => void }) {
  return (
    <EditableTable<FamilyRow>
      name="family"
      columns={FAMILY_COLUMNS}
      blank={{ name: "", relation: "", phone: "", address: "" }}
      defaultValue={defaultValue}
      emptyText="暂无成员，点击下方「添加成员」"
      addText="+ 添加成员"
      onChange={onChange}
    />
  );
}

const STUDY_WORK_COLUMNS: Column<StudyWorkRow>[] = [
  { key: "start", label: "起始时间", headerClass: "w-44", ym: true },
  { key: "end", label: "结束时间", headerClass: "w-44", ym: true },
  { key: "org", label: "学校或工作单位" },
  { key: "role", label: "担任职务", headerClass: "w-32" },
];

/** 学习和工作经历：整表存 Profile.studyWork */
export function StudyWorkEditor({
  defaultValue,
  onChange,
}: {
  defaultValue: StudyWorkRow[];
  onChange: () => void;
}) {
  return (
    <EditableTable<StudyWorkRow>
      name="studyWork"
      columns={STUDY_WORK_COLUMNS}
      blank={{ start: "", end: "", org: "", role: "" }}
      defaultValue={defaultValue}
      emptyText="暂无经历，点击下方「添加经历」"
      addText="+ 添加经历"
      onChange={onChange}
    />
  );
}
