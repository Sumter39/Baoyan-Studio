"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CornerDownRight, FileInput, GitBranch, History, MessageSquare, Pencil, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";

// —— 排版逆向自 VSCode 内置源代码管理「图表」（workbench.desktop.main.js 的 _wn/Ewn）：
//     行高 28、泳道宽 11、点 r=4、配色循环 scmGraph.foreground1-5、逐行画分段泳道线；
//     泳道区宽度按全表最大轨道数取固定值，各行文本同一起点（严格左对齐）——
//     泳道语义是本项目的分支规则（git 分支直觉）：对话与编辑都沿当前分支顺延、
//     恢复到普通节点=从目标点 fork 出一条新分支（线从目标节点圆点分出）、
//     恢复到恢复节点=并入该恢复分支的轨（同色顺延，不开新轨）——
const ROW_HEIGHT = 28;
const LANE_W = 11;
const DOT_R = 4;
/** 泳道配色循环（VSCode scmGraph.foreground1-5） */
const LANE_COLORS = ["#FFB000", "#DC267F", "#994F00", "#40B0A6", "#B66DFF"];
/** 长线阈值：跨度 ≥ 此行数的恢复分支视为「长线」，同分时优先分配到最外围空列 */
const LONG_SPAN_ROWS = 10;
/** ±统计前景（VSCode scmGraph.historyItemHoverAdditions/DeletionsForeground 亮色） */
const ADD_COLOR = "#587C0C";
const DEL_COLOR = "#AD0707";

/** 版本链节点（writer 的 CommitRow 与课程课程版本共用此形状；action 与 writer 版本链同枚举） */
export type GraphCommit = {
  id: number;
  parentId: number | null;
  action: string;
  /** 正文快照：writer 全量链随行携带；课程 diff 链不随行，详情走 detailLoader 异步取 */
  content?: string;
  words: number;
  additions: number;
  deletions: number;
  /** 关联的对话指令定位（writer = messages 下标，课程 = 助手消息 id）；经 promptOfMessage 解析 */
  messageId: number | null;
  /** 动作之外的补充标注（课程 = 改写/恢复涉及的章名），行上小灰字 */
  hint?: string | null;
};

/** 详情面板的正文块（type 决定增删底色，node 由调用方渲染） */
export type GraphDetailBlock = { type: "add" | "del" | "ctx"; node: ReactNode };

type Seg = { d: string; color: string };
type GraphRow = {
  commit: GraphCommit;
  laneIndex: number;
  color: string;
  lanes: number;
  segs: Seg[];
  dots: { x: number; r: number; color: string }[];
};

/**
 * 泳道模拟（分支语义）：节点先归「线」（一条连续节点链 = 一条线），再给线分配列。
 * 归线：普通节点沿父线；恢复到恢复节点并入目标线（恢复链再深都挤同一条线，同色）；
 * init 与恢复到普通节点各开新线（fork 曲线从目标节点圆点分出）。
 * 列分配（VSCode git 图谱的「线灭释放泳道」思路）：每条线占一段行区间 [锚点行, 顶端行]，
 * 区间不相交的线可共用一列；新线在候选列里按「叉线数最少 → 长线取外侧大列号 / 短线贴锚点」选择；
 * 线的列号终身不变（确定性纯函数，新提交追加不引发老线重排）。
 * 连续编辑合并为一个节点：中间保存不显示（隐藏集），只显示每段连续编辑的最后一次，
 * 其显示父节点=沿父链上溯到最近的可见节点（fork 线因此直接汇入该可见圆点）。
 * 再按显示序（新→旧）逐行画线：同轨延续为直线；fork 出的新分支一路下行，在分叉点以圆弧汇入父节点圆点。
 */
function buildGraph(commits: GraphCommit[]): GraphRow[] {
  // 连续编辑合并：被紧邻的下一个编辑覆盖的保存不显示
  const hidden = new Set<number>();
  for (let i = 0; i < commits.length - 1; i++) {
    if (commits[i].action === "save" && commits[i + 1].action === "save") hidden.add(commits[i].id);
  }
  const actionOf = new Map(commits.map((c) => [c.id, c.action]));
  const parentOf = new Map(commits.map((c) => [c.id, c.parentId]));
  // 显示父节点：沿父链上溯，跳过被合并的隐藏节点
  const displayParent = (id: number): number | null => {
    let p = parentOf.get(id) ?? null;
    while (p !== null && hidden.has(p)) p = parentOf.get(p) ?? null;
    return p;
  };
  // 参与显示的提交（隐藏节点剔除，保持时序）
  const shown = commits.filter((c) => !hidden.has(c.id));
  const pos = new Map(shown.map((c, i) => [c.id, i]));

  // —— 第一遍：划线——普通节点沿父线；恢复到恢复节点并入目标线；init 与恢复到普通节点各开新线
  const lineOf = new Map<number, number>();
  const lines: GraphCommit[][] = [];
  for (const c of shown) {
    const dp = displayParent(c.id);
    const targetIsRestore = dp !== null && actionOf.get(dp) === "restore";
    const parentLine = dp !== null && lineOf.has(dp) ? lineOf.get(dp)! : null;
    const joinParent = parentLine !== null && (c.action !== "restore" || targetIsRestore);
    const li = joinParent ? parentLine : lines.length;
    if (!joinParent) lines.push([]);
    lineOf.set(c.id, li);
    lines[li].push(c);
  }

  // —— 第二遍：分配列——候选 = 占用区间与本线区间不相交的列（锚点所在列因区间相接自动排除，
  //     保证恢复到普通节点的 fork 视觉上一定是分叉）；选列先比叉线数，再按长线外推/短线贴锚。
  const lineLo = lines.map((nodes) => {
    const anchor = displayParent(nodes[0].id);
    return anchor !== null && pos.has(anchor) ? pos.get(anchor)! : pos.get(nodes[0].id)!;
  });
  const lineHi = lines.map((nodes) => pos.get(nodes[nodes.length - 1].id)!);
  const order = lines.map((_, i) => i).sort((a, b) => lineLo[a] - lineLo[b] || a - b);
  const columns: { lo: number; hi: number }[][] = [];
  const colOfLine = new Map<number, number>();
  for (const li of order) {
    const lo = lineLo[li];
    const hi = lineHi[li];
    const first = lines[li][0];
    const anchor = displayParent(first.id);
    const parentCol = anchor !== null && lineOf.has(anchor) ? (colOfLine.get(lineOf.get(anchor)!) ?? 0) : 0;
    const cands: number[] = [];
    for (let col = 0; col < columns.length; col++) {
      if (columns[col].every((iv) => iv.hi < lo || iv.lo > hi)) cands.push(col);
    }
    if (!cands.length) {
      const col = columns.length;
      colOfLine.set(li, col);
      columns[col] = [{ lo, hi }];
      continue;
    }
    const span = hi - lo;
    const cross = (col: number) => {
      const c1 = Math.min(col, parentCol);
      const c2 = Math.max(col, parentCol);
      let n = 0;
      for (let m = c1 + 1; m < c2; m++) {
        if ((columns[m] ?? []).some((iv) => !(iv.hi < lo || iv.lo > hi))) n++;
      }
      return n;
    };
    const col = cands
      .map((c) => ({ c, n: cross(c) }))
      .sort(
        (a, b) =>
          a.n - b.n || (span >= LONG_SPAN_ROWS ? b.c - a.c : Math.abs(a.c - parentCol) - Math.abs(b.c - parentCol)),
      )[0].c;
    colOfLine.set(li, col);
    columns[col].push({ lo, hi });
  }

  // 节点 → 列（一条线的所有节点同列同色）
  const tracks = new Map<number, number>();
  for (const [li, nodes] of lines.entries()) {
    const col = colOfLine.get(li)!;
    for (const n of nodes) tracks.set(n.id, col);
  }
  const colorOf = (t: number) => LANE_COLORS[t % LANE_COLORS.length];
  const xOf = (t: number) => LANE_W * (t + 1);

  type Lane = { track: number; color: string; target: number };
  const ordered = [...shown].reverse();
  let lanes: Lane[] = [];
  return ordered.map((c) => {
    const track = tracks.get(c.id) ?? 0;
    const dotX = xOf(track);
    const segs: Seg[] = [];
    const dots: GraphRow["dots"] = [{ x: dotX, r: DOT_R, color: colorOf(track) }];
    const next: Lane[] = [];
    const carry = (l: Lane) => {
      if (!next.some((m) => m.track === l.track && m.target === l.target)) next.push(l);
    };
    let maxSlot = track;
    for (const l of lanes) {
      maxSlot = Math.max(maxSlot, l.track);
      if (l.target === c.id) {
        // 抵达目标行：同轨（沿分支延续）直线进点；异轨（编辑/恢复 fork 出的新分支）S 曲线汇入目标圆点
        // （gitk 式贝塞尔：起止切线都竖直，跨多条泳道也不会撑出怪弧）
        if (l.track === track) {
          segs.push({ d: `M ${xOf(l.track)} 0 V ${ROW_HEIGHT / 2}`, color: l.color });
        } else {
          const x1 = xOf(l.track);
          const k = ROW_HEIGHT / 4;
          segs.push({
            d: `M ${x1} 0 C ${x1} ${k}, ${dotX} ${ROW_HEIGHT / 2 - k}, ${dotX} ${ROW_HEIGHT / 2}`,
            color: l.color,
          });
        }
      } else {
        // 无关轨道：原位穿过并继续向下
        segs.push({ d: `M ${xOf(l.track)} 0 V ${ROW_HEIGHT}`, color: l.color });
        carry(l);
      }
    }
    const dp = displayParent(c.id);
    if (dp !== null && tracks.has(dp)) {
      segs.push({ d: `M ${dotX} ${ROW_HEIGHT / 2} V ${ROW_HEIGHT}`, color: colorOf(track) });
      carry({ track, color: colorOf(track), target: dp });
    }
    lanes = next;
    return { commit: c, laneIndex: track, color: colorOf(track), lanes: maxSlot + 1, segs, dots };
  });
}

/**
 * 版本图谱弹窗（公共层，writer 与课程学习同用）：排版仿 VSCode 内置「图表」——点嵌行内、
 * 行宽随泳道数伸缩、车道线按行分段（分叉/汇入用圆弧），无表头、无动效；底部只留「恢复到此版」。
 * 详情面板正文与「对话指令」的解析由调用方注入（writer=HTML 块 diff，课程=MD 块 diff）。
 */
export function VersionGraphDialog({
  open,
  onClose,
  commits,
  headId,
  title = "版本图谱",
  detailFor,
  detailLoader,
  promptOfMessage,
  onRestoreRequest,
  restoreHint = "把正文恢复到这个版本（对话历史不变）",
}: {
  open: boolean;
  onClose: () => void;
  commits: GraphCommit[];
  headId: number | null;
  title?: string;
  /** 详情面板正文：节点相对上一版（时间正序的前一项）的增删块（同步取，writer 现状） */
  detailFor?: (node: GraphCommit, prev: GraphCommit | null) => GraphDetailBlock[];
  /** 详情面板正文异步取（课程 diff 链：详情按节点向后端要）；与 detailFor 二选一 */
  detailLoader?: (node: GraphCommit, prev: GraphCommit | null) => Promise<GraphDetailBlock[]>;
  /** messageId → 对话指令全文（取不到返回 null，不兜底塞内容） */
  promptOfMessage: (messageId: number) => string | null;
  onRestoreRequest: (node: GraphCommit) => void;
  restoreHint?: string;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** 悬停卡片：行描述的完整内容（portal 到 body，不受弹窗裁剪） */
  const [card, setCard] = useState<{ x: number; y: number; label: string; body: string } | null>(null);

  const rows = useMemo(() => (open && commits.length ? buildGraph(commits) : null), [open, commits]);

  /** 指令行文本（截 42 字）；完整全文走悬停卡 */
  const promptOf = (c: GraphCommit): string => {
    const raw = c.messageId != null ? promptOfMessage(c.messageId) : null;
    if (!raw) return "";
    const text = raw.replace(/\s+/g, " ").trim();
    return text.length > 42 ? `${text.slice(0, 42)}…` : text;
  };

  /** 详情面板正文（同步）：调用方按（节点, 时间正序的前一项；恢复节点即恢复前状态）渲染增删块 */
  const syncDetail = useMemo(() => {
    if (!open || selectedId == null || !detailFor) return null;
    const idx = commits.findIndex((c) => c.id === selectedId);
    if (idx < 0) return null;
    return detailFor(commits[idx], idx > 0 ? commits[idx - 1] : null);
  }, [open, selectedId, commits, detailFor]);
  // 详情面板正文（异步）：课程 diff 链按节点向后端取；请求身份随输入变化，旧详情自然失效
  const detailRequest = useMemo(
    () => ({ open, selectedId, commits, detailLoader }),
    [open, selectedId, commits, detailLoader],
  );
  const [asyncDetail, setAsyncDetail] = useState<{
    request: typeof detailRequest;
    blocks: GraphDetailBlock[];
  } | null>(null);
  useEffect(() => {
    const { open: isOpen, selectedId: id, commits: nodes, detailLoader: load } = detailRequest;
    if (!load || !isOpen || id == null) return;
    const idx = nodes.findIndex((c) => c.id === id);
    if (idx < 0) return;
    let alive = true;
    void load(nodes[idx], idx > 0 ? nodes[idx - 1] : null).then((blocks) => {
      if (alive) setAsyncDetail({ request: detailRequest, blocks });
    });
    return () => {
      alive = false;
    };
  }, [detailRequest]);
  const detail = detailLoader
    ? asyncDetail?.request === detailRequest
      ? asyncDetail.blocks
      : null
    : syncDetail;

  // Esc 关闭（advisors/editor 同模式）
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  // 弹窗头（空图谱占位与正常视图共用）
  const header = (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-neutral-50/40 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <GitBranch size={14} className="shrink-0 text-neutral-700" />
        <h2 className="truncate text-[13.5px] font-medium text-content-emphasis">
          {title}（{rows?.length ?? 0}）
        </h2>
      </div>
      <Tip label="关闭">
        <button
          onClick={onClose}
          className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
        >
          <X size={15} />
        </button>
      </Tip>
    </div>
  );

  // 空图谱：壳 + 占位说明（课程版入口常驻，0 版本也会点开）
  if (!rows) {
    return (
      <div className="fixed inset-0 z-[55] flex items-center justify-center p-4" role="dialog" aria-modal="true">
        <div
          className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
          style={{ animation: "fade-in 160ms ease-out" }}
          onClick={onClose}
        />
        <div
          className="relative flex h-[min(36vh,280px)] w-[min(92vw,672px)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
        >
          {header}
          <div className="flex flex-1 items-center justify-center pb-4">
            <p className="text-[12.5px] text-neutral-400">还没有版本——AI 改写或保存后会记在这里</p>
          </div>
        </div>
      </div>
    );
  }

  const byId = new Map(commits.map((c) => [c.id, c]));
  const selected = selectedId != null ? (byId.get(selectedId) ?? null) : null;
  // 泳道区固定宽：按全表最大泳道数算，各行文本同一起点（严格左对齐）
  const graphW = LANE_W * (Math.max(...rows.map((r) => r.lanes)) + 1);

  /** 恢复链的内容源头：目标若是恢复节点则继续上溯，取最早的非恢复节点（同链恢复节点共用它的内容身份） */
  const contentAnchor = (c: GraphCommit): GraphCommit | null => {
    let cur = c.parentId != null ? (byId.get(c.parentId) ?? null) : null;
    while (cur?.action === "restore") {
      cur = cur.parentId != null ? (byId.get(cur.parentId) ?? null) : null;
    }
    return cur;
  };
  /** 悬停卡片：有指令关联的节点 = 完整指令（课程版带章名行，writer 无 hint 不渲染）；恢复节点 = 内容源头信息（动作 + 字数） */
  const cardInfo = (c: GraphCommit): { label: string; body: string } | null => {
    if (c.action !== "restore" && c.messageId != null) {
      const prompt = promptOfMessage(c.messageId);
      if (prompt?.trim()) return { label: "对话指令", body: c.hint ? `${c.hint}\n${prompt.trim()}` : prompt.trim() };
      return null;
    }
    if (c.action === "upload" && c.hint?.trim()) return { label: "上传文档", body: c.hint.trim() };
    if (c.action === "restore" && c.parentId != null) {
      const anchor = contentAnchor(c);
      if (!anchor) return null;
      return { label: "恢复目标", body: anchor.action === "save" ? `编辑，${anchor.words} 字` : promptOf(anchor) };
    }
    return null;
  };
  /** 非恢复动作的彩色标签：每种功能一个色系（上传=天蓝 / 对话=蓝 / 编辑=翠绿 / 恢复=琥珀；旧 init 无标签） */
  const actionPill = (action: string): { icon: typeof Pencil; label: string; cls: string } | null => {
    switch (action) {
      case "restore":
        return { icon: History, label: "恢复", cls: "border-amber-200 bg-amber-50 text-amber-700" };
      case "save":
        return { icon: Pencil, label: "编辑", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" };
      case "upload":
        return { icon: Upload, label: "上传", cls: "border-sky-200 bg-sky-50 text-sky-700" };
      case "import":
        return { icon: FileInput, label: "课件", cls: "border-violet-200 bg-violet-50 text-violet-700" };
      case "init":
        return null;
      default:
        return { icon: MessageSquare, label: "对话", cls: "border-blue-200 bg-blue-50 text-blue-700" };
    }
  };
  /** 恢复行引用标签的文案：恢复链源头是编辑节点 → 只写「编辑」（暂定，不塞全文）；
      其余（对话/初始源头）显示内容源头的生成指令，取不到就留空（不兜底塞内容） */
  const quoteText = (c: GraphCommit): string | null => {
    if (c.action !== "restore" || c.parentId == null) return null;
    const anchor = contentAnchor(c);
    if (!anchor) return null;
    if (anchor.action === "save") return "编辑";
    return promptOf(anchor) || null;
  };
  const openCard = (e: ReactMouseEvent<HTMLElement>, c: GraphCommit) => {
    const info = cardInfo(c);
    if (!info) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const below = rect.bottom + 220 <= window.innerHeight;
    setCard({
      x: Math.max(8, Math.min(rect.left, window.innerWidth - 400)),
      y: below ? rect.bottom + 6 : Math.max(8, rect.top - 220),
      label: info.label,
      body: info.body,
    });
  };

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div
        className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
        style={{ animation: "fade-in 160ms ease-out" }}
        onClick={onClose}
      />
      <div
        className="relative flex h-[min(76vh,640px)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl transition-[width] duration-300 ease-out"
        style={{
          width: selected ? "min(94vw, 1010px)" : "min(92vw, 672px)",
          animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        {/* 头部：标题 + 关闭 */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-neutral-50/40 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <GitBranch size={14} className="shrink-0 text-neutral-700" />
            <h2 className="truncate text-[13.5px] font-medium text-content-emphasis">
              {title}（{rows?.length ?? 0}）
            </h2>
          </div>
          <Tip label="关闭">
            <button
              onClick={onClose}
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <X size={15} />
            </button>
          </Tip>
        </div>

        {/* 中区：泳道列表 + 节点详情面板（宽度过渡，从左长到右） */}
        <div className="flex min-h-0 flex-1">
          <div className="min-h-0 min-w-0 flex-1 overflow-auto py-1">
            {rows.map((row) => {
              const c = row.commit;
              const isSelected = c.id === selectedId;
              return (
                <div
                  key={c.id}
                  className={cn(
                    "flex h-7 items-center gap-2 pl-2 pr-3",
                    isSelected ? "bg-blue-50" : "hover:bg-neutral-50",
                  )}
                >
                  <svg
                    width={graphW}
                    height={ROW_HEIGHT}
                    viewBox={`0 0 ${graphW} ${ROW_HEIGHT}`}
                    className="shrink-0"
                    aria-hidden
                  >
                    {row.segs.map((s, i) => (
                      <path key={i} d={s.d} fill="none" stroke={s.color} strokeWidth={2} strokeLinecap="round" />
                    ))}
                    {row.dots.map((d, i) => (
                      <circle
                        key={i}
                        cx={d.x}
                        cy={ROW_HEIGHT / 2}
                        r={d.r}
                        fill={d.color}
                        stroke="#fff"
                        strokeWidth={2}
                      />
                    ))}
                  </svg>
                  <button
                    type="button"
                    onClick={() => setSelectedId((cur) => (cur === c.id ? null : c.id))}
                    className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-left"
                  >
                    {(() => {
                      const pill = actionPill(c.action);
                      return (
                        <span className="inline-flex w-[58px] shrink-0 items-center">
                          {pill ? (
                            <span
                              className={cn(
                                "inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[11px] font-medium",
                                pill.cls,
                              )}
                            >
                              <pill.icon size={10} className="shrink-0" />
                              {pill.label}
                            </span>
                          ) : null}
                        </span>
                      );
                    })()}
                    {c.action === "restore" ? (
                      quoteText(c) != null ? (
                        <span
                          onMouseEnter={(e) => openCard(e, c)}
                          onMouseLeave={() => setCard(null)}
                          className="inline-flex h-5 min-w-0 max-w-[calc(100%-58px)] items-center gap-1.5 rounded-full border border-border-subtle bg-neutral-50 px-2 text-[11px] text-neutral-600"
                        >
                          <CornerDownRight size={10} className="shrink-0 text-neutral-400" />
                          <span className="min-w-0 truncate">{quoteText(c)}</span>
                          <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{c.words} 字</span>
                        </span>
                      ) : null
                    ) : (
                      <span className="min-w-0 flex-1 truncate">
                        {/* 内层随文字收缩：只有悬到文字本体才出卡，右侧空白不触发；flex-1 宽度下只在真截断处出省略号 */}
                        <span
                          onMouseEnter={(e) => openCard(e, c)}
                          onMouseLeave={() => setCard(null)}
                          className="inline-block max-w-full truncate align-middle text-[12.5px] text-neutral-800"
                        >
                          {/* 编辑行右侧留空；上传/课件行显示来源名；对话行显示生成指令（取不到就留空，不兜底） */}
                          {c.action === "save" ? "" : c.action === "import" || c.action === "upload" ? (c.hint ?? "") : promptOf(c)}
                        </span>
                      </span>
                    )}
                  </button>
                  {c.action !== "restore" ? (
                    <span className="shrink-0 text-[10.5px] tabular-nums text-neutral-400">{c.words} 字</span>
                  ) : null}
                  <span className="w-12 shrink-0 text-left text-[10px] tabular-nums">
                    {/* 有父版必显示（+0 −0 也写）；init 无父版无对比，全零时留空 */}
                    {c.parentId !== null || c.additions || c.deletions ? (
                      <>
                        <span style={{ color: ADD_COLOR }}>+{c.additions}</span>{" "}
                        <span style={{ color: DEL_COLOR }}>−{c.deletions}</span>
                      </>
                    ) : null}
                  </span>
                  <span className="flex w-14 shrink-0 items-center justify-end">
                    {c.id === headId ? (
                      <span className="inline-flex h-5 items-center gap-1 rounded-md border border-[#FFB000] bg-neutral-50 px-1.5 text-[11px] font-medium text-neutral-800">
                        <GitBranch size={10} />
                        HEAD
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 节点详情面板：宽度过渡（从左长到右）；正文由调用方渲染，相对上一版的新增/删除块高亮 */}
          <div
            className="shrink-0 overflow-hidden transition-[width] duration-300 ease-out"
            style={{ width: selected ? 408 : 0 }}
          >
            {selected ? (
              <div className="flex h-full w-[408px] flex-col border-l border-border-subtle bg-neutral-50/40">
                {/* 面板头：动作标签 + 字数 */}
                <div className="flex shrink-0 items-center gap-1.5 border-b border-neutral-100 px-3 py-2">
                  {(() => {
                    const pill = actionPill(selected.action);
                    return pill ? (
                      <span
                        className={cn(
                          "inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium",
                          pill.cls,
                        )}
                      >
                        <pill.icon size={10} className="shrink-0" />
                        {pill.label}
                      </span>
                    ) : null;
                  })()}
                  {selected.hint ? (
                    <span className="min-w-0 truncate text-[11px] text-neutral-400">{selected.hint}</span>
                  ) : null}
                  <span className="shrink-0 text-[10.5px] tabular-nums text-neutral-400">{selected.words} 字</span>
                  <Tip label="收起详情">
                    <button
                      onClick={() => setSelectedId(null)}
                      className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
                    >
                      <X size={13} />
                    </button>
                  </Tip>
                </div>
                {/* 正文：与上一版的块级 diff（绿=这步新增，红=这步删除）；异步详情未到时显示载入中 */}
                <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
                  {detail ? (
                    <div className="flex flex-col gap-2 text-[12.5px] leading-relaxed text-neutral-700 [&_p]:m-0">
                      {detail.map((b, i) =>
                        b.type === "add" ? (
                          <div key={i} className="-mx-1.5 rounded bg-emerald-50 px-1.5 py-1 text-neutral-800">
                            {b.node}
                          </div>
                        ) : b.type === "del" ? (
                          <div
                            key={i}
                            className="-mx-1.5 rounded bg-red-50/70 px-1.5 py-1 text-neutral-400 [&_p]:line-through [&_p]:decoration-red-300 [&_p]:text-neutral-400"
                          >
                            {b.node}
                          </div>
                        ) : (
                          <div key={i}>{b.node}</div>
                        ),
                      )}
                    </div>
                  ) : (
                    <p className="text-[12px] text-neutral-400">详情载入中…</p>
                  )}
                </div>
                {/* 唯一动作：恢复到此版（内容宽居中，两侧留白） */}
                <div className="flex shrink-0 items-center justify-center border-t border-neutral-200 bg-white/60 px-3 py-2.5">
                  <Tip label={selected.id === headId ? "这就是当前正文" : restoreHint} side="bottom">
                    <button
                      onClick={() => onRestoreRequest(selected)}
                      disabled={selected.id === headId}
                      className="inline-flex h-8 w-[260px] items-center justify-center gap-1.5 rounded-md border border-border-subtle bg-white text-[12.5px] text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-50 disabled:cursor-default disabled:bg-neutral-50 disabled:text-neutral-300"
                    >
                      <History size={12} />
                      {selected.id === headId ? "当前版本" : "恢复到此版"}
                    </button>
                  </Tip>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* 行描述的悬停卡片：完整内容，基调对齐弹窗/下拉 */}
      {card
        ? createPortal(
            <div
              className="fixed z-[70] w-[min(380px,80vw)] max-h-52 overflow-y-auto scroll-inset-y rounded-lg border border-border-subtle bg-white px-3 py-2.5 shadow-md"
              style={{ left: card.x, top: card.y, animation: "fade-in 120ms ease-out" }}
              onMouseEnter={() => setCard(null)}
            >
              <div className="mb-1.5 text-[11px] font-medium text-neutral-400">{card.label}</div>
              <div className="border-l-2 border-neutral-100 pl-2.5 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-neutral-700">
                {card.body}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
