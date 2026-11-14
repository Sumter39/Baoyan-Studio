"use client";

import { Fragment, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpDown, Check, Clock, Plus, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { addTarget, deleteTarget } from "@/app/actions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useCardDrag } from "@/lib/use-card-drag";
import type { TargetRow } from "@/lib/target-rows";
import { STAGE_BAR, schoolBarTone, schoolNextNode, type Channel } from "@/lib/targets";

/** 全空（默认值）的院校可以直接删，否则必须过确认弹窗 */
const targetPristine = (t: TargetRow) => !t.school && !t.link && t.majors.length === 0;

export function TargetCard({
  t,
  sorting,
  onDelete,
  drag,
}: {
  t: TargetRow;
  /** 排序模式：整卡可拖，点击进入等交互全部失效 */
  sorting: boolean;
  onDelete: () => void;
  drag: {
    isActive: (key: string) => boolean;
    setCardEl: (key: string) => (el: HTMLElement | null) => void;
    onHandlePointerDown: (e: React.PointerEvent<HTMLElement>, key: string) => void;
    width?: number;
    height?: number;
  };
}) {
  const router = useRouter();
  const key = String(t.id);
  const active = drag.isActive(key);
  const bar = STAGE_BAR[schoolBarTone(t.majors)];
  const next = schoolNextNode(t.majors);

  // 悬浮即预取详情页（dev 下 Link 不自动预取，点击才现场编译，所以「点了半天没反应」）
  const prefetch = () => {
    if (!sorting) router.prefetch(`/targets/${t.id}`);
  };

  // 整卡可点进详情，但放行两种情况：点了按钮/链接，或正在选文字（长按复制）——排序模式下不响应
  const open = (e: React.MouseEvent) => {
    if (sorting) return;
    if ((e.target as HTMLElement).closest("button, a")) return;
    if (window.getSelection()?.toString()) return;
    router.push(`/targets/${t.id}`);
  };

  // 专业列出来，超过 6 个才折叠
  const shown = t.majors.slice(0, 6);
  const rest = t.majors.length - shown.length;

  return (
    <Fragment>
      {/* 拖动时同一 DOM 节点原地转为 fixed 跟随指针（节点不能换位，否则 pointer capture 丢失） */}
      <div
        ref={drag.setCardEl(key)}
        data-drag-card
        data-key={key}
        onClick={open}
        onMouseEnter={prefetch}
        onPointerDown={sorting ? (e) => drag.onHandlePointerDown(e, key) : undefined}
        style={
          active
            ? { position: "fixed", width: drag.width, left: 0, top: 0, willChange: "transform" }
            : undefined
        }
        className={`group relative flex min-h-[108px] flex-col justify-center gap-2.5 overflow-hidden rounded-xl border bg-white py-3.5 pl-[18px] pr-3 transition-[border-color,box-shadow,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sorting
            ? "cursor-grab touch-none border-dashed border-neutral-300 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-16px_rgba(16,24,40,0.18)] active:cursor-grabbing"
            : "cursor-pointer border-black/[0.06] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:-translate-y-0.5 hover:border-black/[0.12] hover:shadow-[0_14px_36px_-16px_rgba(16,24,40,0.22)]"
        } ${active ? "z-50 cursor-grabbing shadow-xl ring-1 ring-black/10" : ""}`}
      >
        <span
          className={`absolute inset-y-0 left-0 w-[6px] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:w-[7px] ${bar}`}
        />

        <div className="flex h-6 items-center justify-between gap-1.5">
          <span
            className={`min-w-0 flex-1 truncate text-[14px] font-semibold transition-colors ${
              t.school
                ? `text-content-emphasis ${sorting ? "" : "group-hover:text-blue-600"}`
                : "text-neutral-300"
            }`}
          >
            {t.school || "未命名院校"}
          </span>
          {sorting ? null : (
            <button
              onClick={onDelete}
              title="删除院校"
              className="flex size-5 shrink-0 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        {/* 报考专业：带边框小片，放得下就两个一行 */}
        <div className="flex flex-wrap gap-1">
          {shown.length === 0 ? (
            <span className="rounded-md border border-dashed border-neutral-200 px-1.5 py-0.5 text-[11px] text-neutral-300 group-hover:border-neutral-300 group-hover:text-neutral-500">
              + 专业
            </span>
          ) : (
            shown.map((m) => (
              <span
                key={m.id}
                title={m.majorCode}
                className="max-w-full truncate rounded-md border border-black/[0.07] bg-white px-1.5 py-0.5 text-[11px] leading-4 text-neutral-700 transition-colors group-hover:border-black/[0.14] group-hover:text-neutral-900"
              >
                {m.majorName || "未命名专业"}
              </span>
            ))
          )}
          {rest > 0 ? (
            <span className="rounded-md border border-black/[0.07] px-1.5 py-0.5 text-[11px] leading-4 text-neutral-400 transition-colors group-hover:text-neutral-600">
              还有 {rest} 个
            </span>
          ) : null}
        </div>

        {next ? (
          <span
            className={`-ml-1 flex w-fit items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium tabular-nums ${
              next.days <= 3
                ? "bg-red-50 text-red-600"
                : next.days <= 7
                  ? "bg-amber-50 text-amber-700"
                  : "text-neutral-400"
            }`}
          >
            <Clock size={10} />
            {next.label}
            {next.days === 0 ? "今天" : ` ${next.days} 天`}
          </span>
        ) : null}
      </div>
      {active ? (
        <div
          aria-hidden
          style={{ height: drag.height }}
          className="self-start rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50/50"
        />
      ) : null}
    </Fragment>
  );
}

export function TargetBoard({ targets, channel }: { targets: TargetRow[]; channel: Channel }) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<TargetRow | null>(null);
  /** 排序模式：只有进入后才能拖卡片，其余交互（进详情、删除）全部禁用 */
  const [sorting, setSorting] = useState(false);

  const remove = (id: number) => startTransition(async () => void (await deleteTarget(id)));
  const askDelete = (t: TargetRow) =>
    targetPristine(t) ? remove(t.id) : setConfirming(t);

  // 空闲时把本页所有详情路由预取掉，点击即达（dev 下 Link 不自动预取）
  const router = useRouter();
  useEffect(() => {
    if (sorting) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    let timers: number[] = [];
    const idle = w.requestIdleCallback?.(() => {
      timers = targets.map((t, i) => window.setTimeout(() => router.prefetch(`/targets/${t.id}`), i * 150));
    }, { timeout: 3000 });
    if (idle === undefined) timers = [window.setTimeout(() => targets.forEach((t) => router.prefetch(`/targets/${t.id}`)), 1200)];
    return () => {
      if (idle !== undefined && w.cancelIdleCallback) w.cancelIdleCallback(idle);
      timers.forEach((h) => window.clearTimeout(h));
    };
  }, [router, targets, sorting]);

  // 顺序以数据库 sortOrder 为准（拖拽排序落库后的手动顺序）
  const drag = useCardDrag({
    keys: targets.map((t) => String(t.id)),
    axis: "both",
    onPersist: (ordered) => {
      fetch("/api/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "target", ids: ordered.map(Number) }),
      })
        .then((r) => r.json())
        .then((j) => {
          if (!j.ok) throw new Error(j.error ?? "保存失败");
          router.refresh();
        })
        .catch(() => toast.error("排序保存失败"));
    },
  });

  const majors = targets.reduce((n, t) => n + t.majors.length, 0);
  const urgent = targets.filter((t) => (schoolNextNode(t.majors)?.days ?? 99) <= 7).length;

  return (
    <div className={`flex flex-col gap-3 ${pending ? "opacity-70" : ""} transition-opacity`}>
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-[12px] text-neutral-500">
          {targets.length} 所 · {majors} 个专业
          {urgent > 0 ? (
            <span className="flex items-center gap-0.5 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-red-600">
              <Clock size={10} /> {urgent}
            </span>
          ) : null}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            onClick={() => setSorting((v) => !v)}
            className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] transition-all duration-300 ${
              sorting
                ? "border-emerald-500 bg-emerald-500 text-white hover:bg-emerald-600"
                : "border-border-subtle bg-white text-neutral-600 hover:border-neutral-300 hover:text-neutral-900"
            }`}
          >
            {sorting ? <Check size={12} /> : <ArrowUpDown size={12} />}
            {sorting ? "完成" : "重排序"}
          </button>
          <button
            onClick={() => startTransition(async () => void (await addTarget(channel)))}
            className="flex h-7 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2 text-[11px] text-neutral-600 transition-colors hover:border-neutral-300 hover:text-neutral-900"
          >
            <Plus size={12} /> 添加院校
          </button>
        </div>
      </div>

      {targets.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-neutral-200 py-16">
          <p className="text-[13px] text-neutral-400">「{channel}」下还没有院校</p>
          <p className="text-[11px] text-neutral-300">点右上角添加</p>
        </div>
      ) : (
        <div ref={drag.listRef} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {drag.ordered.map((key) => {
            const t = targets.find((x) => String(x.id) === key);
            if (!t) return null;
            return (
              <TargetCard
                key={t.id}
                t={t}
                sorting={sorting}
                onDelete={() => askDelete(t)}
                drag={drag}
              />
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={`删除「${confirming?.school || "未命名院校"}」`}
        subtitle={
          confirming
            ? [
                `${confirming.majors.length} 个报考专业`,
                confirming.link ? "已填报名链接" : "",
              ]
                .filter(Boolean)
                .join(" · ") || "尚无数据"
            : ""
        }
        description="删除后该校及其专业、附件都会一并移除，且无法恢复。"
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) remove(confirming.id);
          setConfirming(null);
        }}
      />
    </div>
  );
}
