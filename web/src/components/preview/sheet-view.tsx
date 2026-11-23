"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { DomFind } from "./find";
import { ZoomBar, clampZoom, useCtrlWheelZoom, ZOOM_STEP } from "./zoom-bar";

const MAX_ROWS = 2000;
const MAX_COLS = 50;
const ROW_NO_WIDTH = 44;
const MAX_COL_WIDTH = 320;
const MIN_COL_WIDTH = 72;

type Sheet = { name: string; rows: unknown[][]; truncated: boolean };

function decodeText(buffer: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(buffer);
    } catch {
      return new TextDecoder("utf-8").decode(buffer);
    }
  }
}

/** 中文按 2 个字符宽估算，用来给列定宽；真正是否截断仍由 OverflowTip 量 DOM */
function displayUnits(text: string) {
  let units = 0;
  for (const char of text) units += (char.codePointAt(0) ?? 0) > 0x2e80 ? 2 : 1;
  return units;
}

function columnWidths(rows: unknown[][], columns: number) {
  return Array.from({ length: columns }, (_, c) => {
    let units = 2;
    for (let r = 0; r < Math.min(rows.length, 400); r++) {
      units = Math.max(units, displayUnits(String(rows[r]?.[c] ?? "")));
      if (units > 44) break;
    }
    return Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, Math.round(units * 7.2) + 24));
  });
}

/** 首行当表头；表头之外全是数字的列右对齐 */
function numericColumns(rows: unknown[][], columns: number, from: number) {
  return Array.from({ length: columns }, (_, c) => {
    let seen = 0;
    for (let r = from; r < Math.min(rows.length, 200); r++) {
      const value = String(rows[r]?.[c] ?? "").trim();
      if (!value) continue;
      seen++;
      if (!/^[-+]?\d[\d,]*(\.\d+)?%?$/.test(value)) return false;
    }
    return seen > 0;
  });
}

function CellText({
  value,
  width,
  numeric,
  head = false,
}: {
  value: string;
  width: number;
  numeric: boolean;
  head?: boolean;
}) {
  const className = cn(
    "block h-full truncate px-2.5",
    head ? "leading-9" : "leading-8",
    numeric ? "text-right" : "text-left",
  );
  const span = <span className={className}>{value}</span>;
  // 先按估算宽度决定要不要挂浮卡，避免给几万个单元格都建 ResizeObserver；
  // 表格会被拉宽，超过 24 字宽的单元格仍可能截断，一并纳入
  const units = displayUnits(value);
  if (units <= 24 && units * 7 <= width - 18) return span;
  return (
    <OverflowTip
      label={value}
      side="top"
      sideOffset={6}
      maxWidth={360}
      className="text-[12px] leading-5"
    >
      {(ref) => (
        <span ref={ref} className={className}>
          {value}
        </span>
      )}
    </OverflowTip>
  );
}

/** XLSX / XLS / CSV / TSV 原始文件直接预览：冻结表头 + 行号 + 多 sheet 标签 */
export function SheetView({ src, ext, className }: { src: string; ext: string; className?: string }) {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        const XLSX = await import("xlsx");
        if (!alive) return;

        const text = ["csv", "tsv"].includes(ext) ? decodeText(buffer) : undefined;
        const book = text
          ? XLSX.read(text, { type: "string" })
          : XLSX.read(new Uint8Array(buffer), { type: "array", cellDates: true });

        const parsed = book.SheetNames.map((name): Sheet => {
          const ws = book.Sheets[name];
          const all = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" }) as unknown[][];
          return {
            name,
            rows: all.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLS)),
            truncated: all.length > MAX_ROWS || all.some((row) => row.length > MAX_COLS),
          };
        });
        if (!alive) return;
        setSheets(parsed);
        setState("ok");
      } catch (error) {
        console.error("[sheet-view]", error);
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [src, ext]);

  // Ctrl + 滚轮缩放，和 Excel 一致
  useCtrlWheelZoom(
    scrollRef,
    state === "ok",
    useCallback((dir: 1 | -1) => setZoom((current) => clampZoom(current + dir * ZOOM_STEP)), []),
  );

  const sheet = sheets[active];

  const layout = useMemo(() => {
    const rows = sheet?.rows ?? [];
    const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);
    // 表格首行经常是合并标题（如「本科成绩单」），只有一个单元格；下一行才是真正表头
    const filled = (row?: unknown[]) => (row ?? []).filter((cell) => String(cell ?? "").trim()).length;
    const titled = rows.length > 1 && filled(rows[0]) <= 1 && filled(rows[1]) >= 2;
    const headerIndex = titled ? 1 : 0;
    const widths = columnWidths(rows.slice(headerIndex), columns);
    return {
      rows,
      columns,
      widths,
      title: titled ? String(rows[0]?.[0] ?? "") : "",
      header: rows[headerIndex] ?? [],
      body: rows.slice(headerIndex + 1),
      numeric: numericColumns(rows, columns, headerIndex + 1),
      rowOffset: headerIndex + 1,
      total: ROW_NO_WIDTH + widths.reduce((sum, width) => sum + width, 0),
    };
  }, [sheet]);

  function selectSheet(index: number) {
    setActive(index);
    scrollRef.current?.scrollTo({ top: 0, left: 0 });
  }

  return (
    <div className={cn("relative flex h-full flex-col bg-white", className)}>
      {state === "loading" ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-neutral-500">
          <Loader2 size={14} className="animate-spin" />
          正在解析表格…
        </div>
      ) : state === "error" ? (
        <div className="flex flex-1 items-center justify-center text-[13px] text-neutral-500">
          表格解析失败，请下载查看
        </div>
      ) : layout.rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-[13px] text-neutral-500">
          这个表格没有内容
        </div>
      ) : (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto scroll-inset-b">
          <table
            aria-label={`${sheet.name} 表格预览`}
            className="border-separate border-spacing-0 text-[12.5px] leading-5 text-neutral-800"
            style={{ tableLayout: "fixed", width: "100%", minWidth: layout.total, zoom }}
          >
            <colgroup>
              <col style={{ width: ROW_NO_WIDTH }} />
              {layout.widths.map((width, c) => (
                <col key={c} style={{ width }} />
              ))}
              {/* 余宽全给末尾填充列，数据列保持内容宽度；内容超宽时这一列自然收成 0，改由横向滚动 */}
              <col />
            </colgroup>
            <thead>
              {layout.title ? (
                <tr>
                  <td className="sticky left-0 z-10 h-8 border-b border-r border-neutral-200 bg-white px-1 text-center text-[11px] tabular-nums text-neutral-400">
                    1
                  </td>
                  <td
                    colSpan={layout.columns + 1}
                    className="h-8 border-b border-neutral-200 bg-white px-2.5 text-[13px] font-medium text-neutral-800"
                  >
                    {layout.title}
                  </td>
                </tr>
              ) : null}
              <tr>
                <th className="sticky left-0 top-0 z-30 h-9 border-b border-r border-neutral-200 bg-neutral-50 px-1 text-center text-[11px] font-normal tabular-nums text-neutral-400">
                  {layout.rowOffset}
                </th>
                {Array.from({ length: layout.columns }, (_, c) => (
                  <CellHead
                    key={c}
                    value={String(layout.header[c] ?? "")}
                    width={layout.widths[c]}
                    numeric={layout.numeric[c]}
                  />
                ))}
                <th className="sticky top-0 z-20 h-9 border-b border-neutral-200 bg-neutral-50" />
              </tr>
            </thead>
            <tbody>
              {layout.body.map((row, index) => (
                <tr key={index} className="group">
                  <td className="sticky left-0 z-10 h-8 border-b border-r border-neutral-200/80 bg-white px-1 text-center text-[11px] tabular-nums text-neutral-400 group-hover:bg-neutral-50">
                    {layout.rowOffset + index + 1}
                  </td>
                  {Array.from({ length: layout.columns }, (_, c) => {
                    const value = String(row[c] ?? "");
                    return (
                      <td
                        key={c}
                        className={cn(
                          "h-8 border-b border-r border-neutral-200/70 p-0 group-hover:bg-neutral-50",
                          layout.numeric[c] && "tabular-nums",
                        )}
                      >
                        <CellText value={value} width={layout.widths[c]} numeric={layout.numeric[c]} />
                      </td>
                    );
                  })}
                  <td className="h-8 border-b border-neutral-200/70 group-hover:bg-neutral-50" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {state === "ok" ? (
        <ZoomBar zoom={zoom} onChange={setZoom}>
          {sheets.map((item, i) => (
            <button
              key={`${item.name}-${i}`}
              type="button"
              onClick={() => selectSheet(i)}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1 text-[12px] transition-colors",
                i === active
                  ? "bg-white text-neutral-900 shadow-[0_1px_2px_rgb(0_0_0/8%)]"
                  : "text-neutral-500 hover:bg-white/70 hover:text-neutral-800",
              )}
            >
              {item.name}
            </button>
          ))}
          <span className="ml-auto shrink-0 text-[11px] tabular-nums text-neutral-400">
            {sheet?.truncated ? `仅显示前 ${MAX_ROWS} 行 × ${MAX_COLS} 列 · ` : ""}
            {layout.rows.length} 行 · {layout.columns} 列
          </span>
        </ZoomBar>
      ) : null}
      <DomFind targetRef={scrollRef} />
    </div>
  );
}

function CellHead({
  value,
  width,
  numeric,
}: {
  value: string;
  width: number;
  numeric: boolean;
}) {
  return (
    <th
      className="sticky top-0 z-20 h-9 border-b border-r border-neutral-200 bg-neutral-50 p-0 text-[12px] font-medium text-neutral-500 last:border-r-0"
    >
      <CellText value={value} width={width} numeric={numeric} head />
    </th>
  );
}