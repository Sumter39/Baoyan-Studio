"use client";

import { Tip } from "@/components/ui/tooltip";
import { useState } from "react";
import { Check, Paperclip, Trash2, X } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { FilePreview } from "@/components/preview";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, popoverOption } from "@/components/ui/popover";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { revalidateTarget, type MajorPatch } from "@/app/actions";
import { type MajorRow } from "@/features/targets/rows";
import { MAJOR_CATALOG, catalogLabel, parseCatalogLabel } from "@/features/targets/detail/catalog";
import { daysUntil, DEGREES } from "@/lib/targets";
import { FileRowList, UploadButton, fileUrl, LinkOpen, type FileRow } from "@/features/targets/detail/files";

const STEP_NODES = [
  { label: "正在报名中", pass: "报名完成", options: ["正在报名中", "报名完成"] },
  { label: "复试", pass: "进入复试", options: ["进入复试", "未进复试"] },
  { label: "结果", pass: "优营", options: ["优营", "候补", "不通过"] },
] as const;

const FAIL_STATUSES = ["未进复试", "不通过"];

/** 状态 → 所在层（1/2/3），空值或未知为 0（还没选） */
const LEVEL_OF: Record<string, number> = {
  正在报名中: 1,
  报名完成: 1,
  已报名: 1, // 旧数据别名
  进入复试: 2,
  未进复试: 2,
  优营: 3,
  候补: 3,
  不通过: 3,
};

/** 专业卡：学院/专业/方向 → 通知链接/报名截止 → 进度 → 附件 */
export function MajorCard({
  m,
  seq,
  targetId,
  files,
  onPatch,
  onDelete,
  onRefresh,
}: {
  m: MajorRow;
  seq: number;
  targetId: number;
  files: FileRow[];
  onPatch: (p: MajorPatch) => void;
  onDelete: () => void;
  onRefresh: () => void;
}) {
  const [preview, setPreview] = useState<FileRow | null>(null);
  const [looseOpen, setLooseOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const loose = files.filter((f) => !f.docKey);
  // 全空（默认值）的专业直接删，否则必须过确认弹窗
  const majorEmpty = !m.college && !m.majorName && !m.direction && !m.noticeUrl && loose.length === 0;

  const uploadLoose = async (files: File[]) => {
    setBusy(true);
    try {
      for (const f of files) {
        const fd = new FormData();
        fd.append("targetId", String(targetId));
        fd.append("majorId", String(m.id));
        fd.append("file", f);
        await fetch("/api/targets/upload", { method: "POST", body: fd });
      }
      await revalidateTarget(targetId);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const blurPatch = (key: "college" | "direction" | "noticeUrl") => (e: React.FocusEvent<HTMLInputElement>) =>
    e.target.value !== m[key] && onPatch({ [key]: e.target.value });

  // 专业下拉：目录固定，选中即带出代码；不在目录里的现存值也列出来免得丢
  const inCatalog = MAJOR_CATALOG.some((c) => c.name === m.majorName);
  const majorOptions = [
    ...MAJOR_CATALOG.map(catalogLabel),
    ...(inCatalog || !m.majorName ? [] : [catalogLabel({ name: m.majorName, code: m.majorCode })]),
  ];
  const pickMajor = (label: string) => {
    const { name, code } = parseCatalogLabel(label);
    onPatch({ majorName: name, majorCode: code });
  };
  const majorValue = m.majorName ? catalogLabel({ name: m.majorName, code: m.majorCode }) : "";

  // 进度：0/1/2/3 层；已过的层绿色实心，当前层按结果着色（失败红 / 候补黄 / 其余绿）
  const level = LEVEL_OF[m.status] ?? 0;
  const fail = FAIL_STATUSES.includes(m.status);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-white p-4">
      {/* 顶部条：序号 + 底边线，先把两张专业卡隔开再进内容 */}
      <div className="-mx-4 -mb-1 -mt-4 flex items-center gap-2.5 rounded-t-xl border-b border-neutral-200 bg-neutral-100 px-3 py-2">
        <span className="flex h-5 min-w-5 items-center justify-center rounded bg-neutral-900 px-1 text-[10px] font-semibold tabular-nums text-white">
          {String(seq).padStart(2, "0")}
        </span>
        <span className="h-px flex-1 bg-gradient-to-r from-neutral-300/70 to-transparent" />
        <Tip label="删除">
          <button
            onClick={() => (majorEmpty ? onDelete() : setConfirmDel(true))}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-500"
          >
            <Trash2 size={13} />
          </button>
        </Tip>
      </div>

      {/* 第一行：学院 专业（下拉） 方向；学院/专业必填 */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-[180px] flex-1 space-y-1.5">
          <Label className="text-xs font-medium text-neutral-600">
            <span>
              学院
              <span className="ml-0.5 text-rose-500">*</span>
            </span>
          </Label>
          <Input
            defaultValue={m.college}
            onBlur={blurPatch("college")}
            className="h-9 rounded-md border-border-subtle text-[13px] shadow-none"
          />
        </div>
        <div className="w-[250px] shrink-0 space-y-1.5">
          <Label className="text-xs font-medium text-neutral-600">
            <span>
              专业
              <span className="ml-0.5 text-rose-500">*</span>
            </span>
          </Label>
          <Dropdown value={majorValue} options={majorOptions} placeholder="选择专业" searchable onChange={pickMajor} />
        </div>
        <div className="min-w-[150px] flex-1 space-y-1.5">
          <Label className="text-xs font-medium text-neutral-600">方向</Label>
          <Input
            defaultValue={m.direction}
            onBlur={blurPatch("direction")}
            className="h-9 rounded-md border-border-subtle text-[13px] shadow-none"
          />
        </div>
        <div className="w-[136px] shrink-0 space-y-1.5">
          <Label className="text-xs font-medium text-neutral-600">报考类型</Label>
          <Dropdown
            value={m.degreeType && m.degreeType !== "待确认" ? m.degreeType : ""}
            options={DEGREES.filter((d) => d !== "待确认")}
            placeholder="报考类型"
            allowCustom
            onChange={(v) => onPatch({ degreeType: v })}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmDel}
        title={`删除专业「${m.majorName || m.college || "未命名"}」`}
        subtitle={
          [m.college || "", m.majorCode ? `代码 ${m.majorCode}` : "", loose.length ? `${loose.length} 个附件` : ""]
            .filter(Boolean)
            .join(" · ") || "尚无数据"
        }
        description="删除后该专业的附件也会一并移除，且无法恢复。"
        onCancel={() => setConfirmDel(false)}
        onConfirm={() => {
          setConfirmDel(false);
          onDelete();
        }}
      />

      {/* 第二行：通知链接 报名截止时间 */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-[240px] flex-1 space-y-1.5">
          <Label className="text-xs font-medium text-neutral-600">通知链接</Label>
          <div className="relative">
            <Input
              defaultValue={m.noticeUrl}
              onBlur={blurPatch("noticeUrl")}
              className="h-9 rounded-md border-border-subtle pr-9 text-[12px] shadow-none"
            />
            {m.noticeUrl ? <LinkOpen href={m.noticeUrl} title="打开通知" /> : null}
          </div>
        </div>
        <div className="w-[170px] shrink-0 space-y-1.5">
          <Label className="flex items-baseline gap-1.5 text-xs font-medium text-neutral-600">
            报名截止
            {(() => {
              const d = daysUntil(m.applyAt);
              return d !== null ? (
                <span
                  className={`text-[11px] font-normal tabular-nums ${
                    d < 0 ? "text-neutral-300" : d <= 3 ? "font-medium text-red-600" : "text-neutral-400"
                  }`}
                >
                  {d < 0 ? "已过" : d === 0 ? "今天" : `${d} 天`}
                </span>
              ) : null;
            })()}
          </Label>
          <input
            type="date"
            defaultValue={m.applyAt}
            onChange={(e) => onPatch({ applyAt: e.target.value })}
            className="h-9 w-full rounded-md border border-border-subtle bg-white px-2 text-[13px] text-content-default outline-none transition-colors hover:border-neutral-300 focus:border-neutral-400"
          />
        </div>
      </div>

      {/* 第三行：三节点进度——轨道贯穿式 stepper（轨道在圆心后方，三站等距；点节点弹出该层的选择） */}
      <div className="flex items-center gap-4">
        <span className="shrink-0 text-xs font-medium text-neutral-600">进度</span>
        {(() => {
          // 当前层配色：失败红 / 候补·正在报名中黄 / 报名完成·进入复试·优营绿
          const tone = fail
            ? { border: "border-red-500", text: "text-red-600", hex: "#ef4444", glow: "shadow-[0_0_0_4px_#ef444426]" }
            : m.status === "候补" || m.status === "正在报名中"
              ? {
                  border: "border-amber-500",
                  text: "text-amber-600",
                  hex: "#f59e0b",
                  glow: "shadow-[0_0_0_4px_#f59e0b26]",
                }
              : {
                  border: "border-emerald-500",
                  text: "text-emerald-600",
                  hex: "#10b981",
                  glow: "shadow-[0_0_0_4px_#10b98126]",
                };
          // 每段线取右端顶点的颜色，纯色
          const GREEN = "#10b981";
          const nodeHex = (idx: number) => (idx < level ? GREEN : tone.hex);
          return (
            <div className="relative mx-auto h-12 w-full max-w-[280px]">
              {/* 轨道：从第一站圆心到第三站圆心（三等分布局，圆心在 1/6、1/2、5/6 处） */}
              <span className="absolute left-[16.6667%] right-[16.6667%] top-[13px] h-[2px] rounded-full bg-neutral-200" />
              {/* 填充：两段独立着色，宽度平滑过渡 */}
              {[1, 2].map((s) => (
                <span
                  key={s}
                  className="absolute top-[13px] h-[2px] rounded-full transition-[width] duration-500"
                  style={{
                    left: `${16.6667 + (s - 1) * 33.3333}%`,
                    width: level >= s + 1 ? "33.3333%" : "0%",
                    background: nodeHex(s + 1),
                  }}
                />
              ))}
              {STEP_NODES.map((node, i) => {
                const idx = i + 1;
                const doneN = idx < level;
                const cur = idx === level;
                // 只有黄色状态（正在报名中/候补）显示数字；绿/红一旦选定直接 ✓ / X
                const amberCur = cur && (m.status === "正在报名中" || m.status === "候补");
                const greenN = doneN || (cur && !fail && !amberCur);
                // 圆圈下的文字：该层状态被选中时显示所选值；跳层默认完成时显示肯定项；否则显示层名
                const text = (node.options as readonly string[]).includes(m.status)
                  ? m.status
                  : doneN
                    ? node.pass
                    : node.label;
                return (
                  <span
                    key={node.label}
                    className="absolute top-0 flex w-[33.3333%] flex-col items-center gap-1"
                    style={{ left: `${(i * 100) / 3}%` }}
                  >
                    <Popover
                      title={`${node.label}：${node.options.join(" / ")}`}
                      summary={
                        <span
                          className={`flex size-7 items-center justify-center rounded-full border-2 text-[11px] font-semibold transition-all duration-200 group-hover/node:scale-110 ${
                            greenN
                              ? "border-emerald-500 bg-emerald-500 text-white shadow-[0_2px_8px_#10b98159]"
                              : cur && fail
                                ? // 红色状态即终点：红底白 X
                                  "border-red-500 bg-red-500 text-white shadow-[0_2px_8px_#ef444459]"
                                : cur
                                  ? `border-2 ${tone.border} bg-white ${tone.text} ${tone.glow}`
                                  : "border-neutral-200 bg-white text-neutral-300"
                          }`}
                        >
                          {greenN ? (
                            <Check size={13} strokeWidth={3} />
                          ) : cur && fail ? (
                            <X size={13} strokeWidth={3} />
                          ) : (
                            idx
                          )}
                        </span>
                      }
                      summaryClass="group/node cursor-pointer"
                      panelClass="min-w-[104px]"
                    >
                      {(close) =>
                        node.options.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => {
                              onPatch({ status: opt });
                              close();
                            }}
                            className={`${popoverOption} ${opt === m.status ? "bg-blue-50 font-medium text-blue-700" : "text-content-default"}`}
                          >
                            {opt}
                          </button>
                        ))
                      }
                    </Popover>
                    <span
                      className={`text-[10px] font-medium ${
                        doneN ? "text-emerald-600" : cur ? tone.text : "text-neutral-400"
                      }`}
                    >
                      {text}
                    </span>
                  </span>
                );
              })}
            </div>
          );
        })()}
        {m.status ? (
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              fail
                ? "border-red-200 bg-red-50 text-red-600"
                : m.status === "候补" || m.status === "正在报名中"
                  ? "border-amber-200 bg-amber-50 text-amber-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {m.status}
          </span>
        ) : null}
      </div>

      {/* 第四行：附件（回形针转向 = 展开，徽标计数） */}
      <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-3">
        <button
          onClick={() => setLooseOpen((v) => !v)}
          className="group flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 transition-colors hover:bg-neutral-50"
        >
          <Paperclip
            size={12}
            className={`transition-transform duration-200 ${
              looseOpen ? "rotate-[135deg] text-blue-500" : "text-neutral-400 group-hover:text-neutral-600"
            }`}
          />
          <span className="text-xs font-medium text-neutral-600">附件</span>
          <span
            className={`rounded px-1.5 text-[10px] tabular-nums transition-colors ${
              looseOpen
                ? "bg-blue-50 text-blue-600"
                : loose.length > 0
                  ? "bg-neutral-100 text-neutral-500"
                  : "bg-neutral-50 text-neutral-300"
            }`}
          >
            {loose.length}
          </span>
        </button>
        {looseOpen ? (
          <div className="flex flex-col gap-1">
            <FileRowList targetId={targetId} files={loose} onRefresh={onRefresh} onPreview={setPreview} />
            <UploadButton onPick={uploadLoose} busy={busy} label="上传附件" />
          </div>
        ) : null}
      </div>

      {preview ? (
        <FilePreview
          file={preview}
          url={(download) => fileUrl(preview.id, download)}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- 页面 */
