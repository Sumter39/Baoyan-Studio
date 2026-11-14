"use client";

import { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  FileText,
  Mail,
  MessagesSquare,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Pin,
  PinOff,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { IconNewChat } from "@/components/icons";
import { docWords } from "@/lib/doc-html";
import { ACTION_LABEL, formatChatTime, STATEMENT_SCENES, type CommitRow, type DocRow, type StatementSceneKey } from "@/lib/statement";
import { cn } from "@/lib/utils";
import { GitBranch } from "lucide-react";

/** 左栏顶部的场景标识（原全站顶栏内容落位） */
const SCENE_META: Record<StatementSceneKey, { icon: typeof Mail; label: string }> = {
  taocixin: { icon: Mail, label: "套磁信" },
  reply: { icon: MessagesSquare, label: "回复邮件" },
  ps: { icon: FileText, label: "个人陈述" },
  interview: { icon: MessagesSquare, label: "面试介绍" },
  recommend: { icon: PenLine, label: "推荐信" },
};

/** 会话分组：今天 / 昨天 / 7 天内 / 30 天内 / 更早（DeepSeek 式） */
function timeGroup(iso: string): string {
  const t = new Date(iso).getTime();
  const now = new Date();
  const day = 86_400_000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= startOfToday) return "今天";
  if (t >= startOfToday - day) return "昨天";
  if (t >= startOfToday - 7 * day) return "7 天内";
  if (t >= startOfToday - 30 * day) return "30 天内";
  return "更早";
}

/** 左区·历史会话：常驻侧栏（参考网页版 AI 对话的会话列表审美）；宽度由外层容器控制 */
export function SessionsPanel({
  docs,
  savedId,
  commits,
  headId,
  sceneKey,
  onLoad,
  onDelete,
  onArchive,
  onNew,
  onOpenGraph,
  onCollapse,
  onRename,
  onPin,
}: {
  docs: DocRow[];
  savedId: number | null;
  commits: CommitRow[] | null;
  headId: number | null;
  sceneKey: StatementSceneKey;
  onLoad: (d: DocRow) => void;
  onDelete: (id: number) => void;
  onArchive: (id: number, archive: boolean) => void;
  onNew: () => void;
  onOpenGraph: () => void;
  onCollapse: () => void;
  onRename: (id: number, title: string) => void;
  onPin: (id: number, pin: boolean) => void;
}) {
  /** 「…」菜单：锚定条目 id + 弹出坐标 */
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  /** 行内重命名的条目 */
  const [renameId, setRenameId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  /** 会话搜索：点 🔍 展开，输入即过滤 */
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  // 位置分组（DeepSeek 式）：置顶优先，按上次对话时间归组；已存档单独成组垫底
  const active = docs
    .filter((d) => !d.archivedAt)
    .slice()
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const archived = docs.filter((d) => d.archivedAt);
  const groups: { label: string; items: DocRow[] }[] = [];
  for (const label of ["今天", "昨天", "7 天内", "30 天内", "更早"]) {
    const items = active.filter((d) => timeGroup(d.updatedAt) === label);
    if (items.length) groups.push({ label, items });
  }
  if (archived.length) groups.push({ label: "已存档", items: archived });
  const menuDoc = menu ? docs.find((d) => d.id === menu.id) ?? null : null;

  const openMenu = (d: DocRow, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const x = Math.max(8, r.right - 140);
    const y = r.bottom + 4 + 140 > window.innerHeight ? r.top - 144 : r.bottom + 4;
    setMenu({ id: d.id, x, y });
  };

  const commitRename = () => {
    if (renameId !== null && renameText.trim()) onRename(renameId, renameText);
    setRenameId(null);
  };

  const scene = SCENE_META[sceneKey];
  const q = searchText.trim().toLowerCase();
  const visibleGroups = q
    ? groups
        .map((g) => ({ label: g.label, items: g.items.filter((d) => (d.title || "").toLowerCase().includes(q)) }))
        .filter((g) => g.items.length)
    : groups;
  return (
    <aside className="flex h-full w-full flex-col pr-1">
      {/* 顶行：当前场景（原全站顶栏的内容落位）+ 搜索 + 收起 */}
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-2.5">
        <scene.icon size={16} className="shrink-0 text-neutral-700" />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-none text-content-emphasis">
          {scene.label}
        </h2>
        <button
          onClick={() => setSearchOpen((v) => !v)}
          title="搜索"
          className={cn(
            "shrink-0 rounded-md p-1.5 transition-colors",
            searchOpen ? "bg-neutral-200/70 text-neutral-700" : "text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-700",
          )}
        >
          <Search size={16} />
        </button>
        <button
          onClick={onCollapse}
          title="收起"
          className="shrink-0 rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-neutral-700"
        >
          <PanelLeftClose size={16} />
        </button>
      </div>

      {/* 搜索框：点 🔍 展开，输入即过滤 */}
      {searchOpen ? (
        <div className="mt-2 shrink-0 px-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-2 py-1.5">
            <Search size={12} className="shrink-0 text-neutral-400" />
            <input
              autoFocus
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchText("");
                  setSearchOpen(false);
                }
              }}
              placeholder="搜索历史会话…"
              className="h-5 w-full bg-transparent text-[12.5px] outline-none placeholder:text-neutral-300"
            />
            {searchText ? (
              <button
                onClick={() => setSearchText("")}
                title="清空"
                className="shrink-0 rounded p-0.5 text-neutral-300 transition-colors hover:bg-neutral-100 hover:text-neutral-600"
              >
                <X size={12} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* DeepSeek 式新建按钮：⊕ 在文字上方 */}
      <div className="mt-3 shrink-0 px-2">
        <button
          onClick={onNew}
          title="新建"
          className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-white text-[14px] font-medium text-[#0f1115] shadow-[0_-2px_2px_rgba(72,104,178,0.04),0_2px_2px_rgba(106,111,117,0.09),0_1px_2px_rgba(72,104,178,0.08)] transition-[box-shadow] duration-300 hover:shadow-[0_4px_4px_rgba(72,104,178,0.04),0_-3px_4px_rgba(72,104,178,0.04),0_6px_6px_rgba(106,111,117,0.1)]"
        >
          <IconNewChat className="size-[18px] shrink-0" />
          开启新对话
        </button>
      </div>

      {/* 会话列表：按上次对话时间分组 */}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto pb-2">
        {visibleGroups.length === 0 ? (
          <p className="px-3 py-3 text-[12px] leading-relaxed text-neutral-400">
            {q ? "没有匹配的会话" : "生成后自动记入"}
          </p>
        ) : (
          visibleGroups.map((g) => (
            <div key={g.label}>
              <div className="px-3 pb-1.5 pt-3.5 text-[12px] text-neutral-400">{g.label}</div>
              <div className="space-y-0.5">
                {g.items.map((d) => (
                  <div
                    key={d.id}
                    className={cn(
                      "group relative flex h-10 items-center gap-1 rounded-lg px-3 transition-colors",
                      savedId === d.id ? "bg-blue-100/50" : "hover:bg-[#f1f3f5]",
                    )}
                  >
                    {renameId === d.id ? (
                      <input
                        autoFocus
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") setRenameId(null);
                        }}
                        onBlur={commitRename}
                        className="min-w-0 flex-1 rounded border border-blue-300 bg-white px-1.5 py-1 text-[13px] outline-none"
                      />
                    ) : (
                      <>
                        <button
                          onClick={() => onLoad(d)}
                          title={`${ACTION_LABEL[d.lastAction] ? `${ACTION_LABEL[d.lastAction]} · ` : ""}${new Date(d.updatedAt).toLocaleString("zh-CN")} · ${docWords(d.content)} 字`}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className={cn("flex min-w-0 items-center gap-1.5 text-[14px] font-medium", savedId === d.id ? "text-blue-600" : "text-[#0f1115]")}>
                            {d.pinned ? <Pin size={11} className="shrink-0 text-neutral-400" /> : null}
                            <span className="truncate leading-snug">{d.title || "未命名"}</span>
                          </span>
                        </button>
                        <span className={cn("shrink-0 text-[11px] tabular-nums text-neutral-400 transition-opacity", menu?.id === d.id ? "hidden" : "group-hover:opacity-0")}>{formatChatTime(d.updatedAt)}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openMenu(d, e.currentTarget);
                          }}
                          title="更多操作"
                          className={cn(
                            "absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 opacity-0 transition-all hover:bg-neutral-200/70 hover:text-neutral-700 group-hover:opacity-100",
                            menu?.id === d.id && "opacity-100",
                          )}
                        >
                          <MoreHorizontal size={15} />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* 条目操作菜单（DeepSeek 式「…」弹出；fixed 定位避免被滚动容器裁切） */}
      {menu && menuDoc ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div
            className="fixed z-50 w-36 rounded-lg border border-border-subtle bg-white py-1 shadow-lg"
            style={{ left: menu.x, top: menu.y }}
          >
            <button
              onClick={() => {
                setRenameId(menuDoc.id);
                setRenameText(menuDoc.title || "");
                setMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-content-default transition-colors hover:bg-neutral-100"
            >
              <PenLine size={12} className="text-neutral-400" />
              重命名
            </button>
            {!menuDoc.archivedAt ? (
              <button
                onClick={() => {
                  onPin(menuDoc.id, !menuDoc.pinned);
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-content-default transition-colors hover:bg-neutral-100"
              >
                {menuDoc.pinned ? <PinOff size={12} className="text-neutral-400" /> : <Pin size={12} className="text-neutral-400" />}
                {menuDoc.pinned ? "取消置顶" : "置顶"}
              </button>
            ) : null}
            <button
              onClick={() => {
                onArchive(menuDoc.id, !menuDoc.archivedAt);
                setMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-content-default transition-colors hover:bg-neutral-100"
            >
              {menuDoc.archivedAt ? <ArchiveRestore size={12} className="text-neutral-400" /> : <Archive size={12} className="text-neutral-400" />}
              {menuDoc.archivedAt ? "恢复" : "存档"}
            </button>
            <button
              onClick={() => {
                onDelete(menuDoc.id);
                setMenu(null);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-red-600 transition-colors hover:bg-red-50"
            >
              <Trash2 size={12} />
              删除
            </button>
          </div>
        </>
      ) : null}

      {/* 版本图谱入口：点开 ZCode「Git 图谱」式弹窗 */}
      {savedId !== null && commits && commits.length ? (
        <button
          onClick={onOpenGraph}
          className="mt-2 flex h-10 w-full shrink-0 items-center gap-2 rounded-lg border-t border-neutral-100 px-1 text-left transition-colors hover:bg-neutral-100/70"
        >
          <GitBranch size={15} className="shrink-0 text-neutral-500" />
          <span className="text-[14px] font-semibold text-content-emphasis">版本图谱（{commits.length}）</span>
        </button>
      ) : null}
    </aside>
  );
}

/** 左栏收起态：48px 窄条，图标各自浮在圆角白块上（对齐 DeepSeek 侧栏的浮层卡质感），点按钮展开 */
export function CollapsedRail({ onExpand }: { onExpand: () => void }) {
  return (
    <button
      onClick={onExpand}
      title="展开"
      className="group flex h-full w-full flex-col items-center gap-2.5 py-2 transition-colors hover:bg-neutral-100"
    >
      <span className="flex size-9 items-center justify-center rounded-xl bg-white text-neutral-400 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)] transition-colors group-hover:text-neutral-600">
        <PanelLeftOpen size={16} />
      </span>
      <span className="flex flex-1 items-center gap-2 text-[11px] text-neutral-400 transition-colors group-hover:text-neutral-600" style={{ writingMode: "vertical-rl", letterSpacing: 4 }}>
        历史会话
      </span>
    </button>
  );
}

/** URL ?scene= → 合法场景 key，非法回退套磁信 */
export function sceneOf(v: string | null): StatementSceneKey {
  return STATEMENT_SCENES.some((s) => s.key === v) ? (v as StatementSceneKey) : "taocixin";
}

