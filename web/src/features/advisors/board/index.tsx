"use client";

import { Tip } from "@/components/ui/tooltip";
import { Suspense, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Plus, Search } from "lucide-react";
import { toast } from "@/lib/toast";
import { deleteAdvisor, patchAdvisor } from "@/app/actions";
import { AdvisorEditor, type EditorState } from "@/features/advisors/editor";
import { AiDraftSheet } from "@/features/advisors/ai-draft-sheet";
import { MailPanel } from "@/features/advisors/mail/panel";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  ADVISOR_STAGES,
  collegeLabel,
  groupAdvisors,
  schoolLabel,
  stageBarClass,
  stagePillClass,
  type AdvisorRow,
} from "@/lib/advisors";
import { AdvisorLine, SchoolParam, StageDots } from "@/features/advisors/board/rows";
import { STAGE_BAR } from "@/lib/targets";
import { cn } from "@/lib/utils";

/**
 * 导师库：学校 → 学院 → 导师 三级展开。
 * 状态/搜索生效时强制展开全部层级，避免「筛出了人却还折叠着」。
 */
export function AdvisorBoard({
  advisors,
  today,
}: {
  advisors: AdvisorRow[];
  /** YYYY-MM-DD，服务端给，避免客户端拿到和 SSR 不一致的日期 */
  today: string;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("");
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [pending, setPending] = useState<AdvisorRow | null>(null);
  /** 右侧对话栏正对着哪位导师（始终从最新列表里取，同步推进度后不串数据） */
  const [mailId, setMailId] = useState<number | null>(null);
  /** AI 文书「放进发送框」带来的草稿（advisorId + 主题 + 正文，正文可带 HTML 格式） */
  const [mailDraft, setMailDraft] = useState<{
    advisorId: number;
    subject: string;
    body: string;
    html?: string;
  } | null>(null);
  /** 本轮已用旗帜标记「已分析」的导师：角标立即清零，不等 router.refresh 回来 */
  const [cleared, setCleared] = useState<Set<number>>(() => new Set());
  /** AI 分析草稿确认面板 */
  const [aiOpen, setAiOpen] = useState(false);

  const all = useMemo(() => groupAdvisors(advisors), [advisors]);
  const [openSchools, setOpenSchools] = useState<Set<string>>(() => new Set(all.length ? [all[0].name] : []));
  const [openColleges, setOpenColleges] = useState<Set<string>>(
    () => new Set(all[0]?.colleges[0] ? [`${all[0].name}/${all[0].colleges[0].name}`] : []),
  );

  // AI 文书「放进发送框」：跨页带来的草稿，打开对应对话并注入撰写栏
  useEffect(() => {
    const raw = sessionStorage.getItem("mail-draft");
    if (!raw) return;
    try {
      const d = JSON.parse(raw) as { advisorId: number; subject: string; body: string; html?: string };
      setMailId(d.advisorId);
      setMailDraft(d);
    } finally {
      sessionStorage.removeItem("mail-draft");
    }
  }, []);

  // 位置记忆：恢复上次正对的导师（并展开其学校/学院分组），切走再回来不丢位置
  useEffect(() => {
    const raw = localStorage.getItem("advisors-selected");
    if (!raw) return;
    const adv = advisors.find((a) => a.id === Number(raw));
    if (!adv || !adv.email) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 挂载后恢复上次选择的导师
    setMailId(adv.id);
    const s = schoolLabel(adv.school);
    const c = collegeLabel(adv.college);
    setOpenSchools((prev) => new Set(prev).add(s));
    setOpenColleges((prev) => new Set(prev).add(`${s}/${c}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mailId !== null) localStorage.setItem("advisors-selected", String(mailId));
  }, [mailId]);
  const mailFor = mailId === null ? null : (advisors.find((a) => a.id === mailId) ?? null);

  // 抽屉底部 AI 助手块与本页的联动：打开草稿面板 / 分析完成后刷新并弹出面板 /
  // 点「未分析来信」统计行 → 主界面切到只看未分析
  useEffect(() => {
    const openDrafts = () => setAiOpen(true);
    const analyzed = () => {
      start(() => router.refresh());
      setAiOpen(true);
    };
    const showUnanalyzed = () => {
      setQuery("");
      setStage("unanalyzed");
    };
    window.addEventListener("advisors:ai-drafts", openDrafts);
    window.addEventListener("advisors:ai-analyzed", analyzed);
    window.addEventListener("advisors:unanalyzed", showUnanalyzed);
    return () => {
      window.removeEventListener("advisors:ai-drafts", openDrafts);
      window.removeEventListener("advisors:ai-analyzed", analyzed);
      window.removeEventListener("advisors:unanalyzed", showUnanalyzed);
    };
    // start/router 均为稳定引用
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const forced = Boolean(query.trim() || stage);

  /** 乐观清零后的有效未分析数 */
  const effUnanalyzed = (a: AdvisorRow) => (cleared.has(a.id) ? 0 : a.unanalyzed);

  /** 只按搜索词过滤（阶段/未分析筛选不介入）：顶部各 pill 与列表的统一计数口径 */
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return advisors;
    return advisors.filter((a) =>
      [a.school, a.college, a.name, a.title, a.field, a.email].join(" ").toLowerCase().includes(q),
    );
  }, [advisors, query]);

  const filtered = useMemo(
    () => searched.filter((a) => (stage === "unanalyzed" ? effUnanalyzed(a) > 0 : stage ? a.stage === stage : true)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searched, stage, cleared],
  );
  const groups = useMemo(() => groupAdvisors(filtered), [filtered]);

  const stageCount = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of searched) m[a.stage] = (m[a.stage] ?? 0) + 1;
    return m;
  }, [searched]);

  const unanalyzedCount = useMemo(
    () => searched.reduce((n, a) => n + (effUnanalyzed(a) > 0 ? 1 : 0), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searched, cleared],
  );

  const toggleSchool = (name: string) =>
    setOpenSchools((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const toggleCollege = (school: string, college: string) =>
    setOpenColleges((prev) => {
      const key = `${school}/${college}`;
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** 改进度时顺手记一次「今天联系过」，首次联系空着就一起补上 */
  const setStageOf = (a: AdvisorRow, next: string) => {
    if (next === a.stage) return;
    start(async () => {
      await patchAdvisor(
        a.id,
        next === "待联系" ? { stage: next } : { stage: next, lastAt: today, firstAt: a.firstAt || today },
      );
      router.refresh();
    });
  };

  /** 旗帜：该导师未分析来信整组标记为已人工分析（AI 批量分析会跳过），角标乐观清零 */
  const markAnalyzed = (a: AdvisorRow) => {
    if (a.unanalyzed === 0) return;
    const n = a.unanalyzed;
    setCleared((prev) => new Set(prev).add(a.id));
    start(async () => {
      const res = await fetch("/api/mail/mark-analyzed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ advisorId: a.id }),
      })
        .then((r) => r.json())
        .catch(() => ({ ok: false }));
      if (!res.ok) {
        setCleared((prev) => {
          const next = new Set(prev);
          next.delete(a.id);
          return next;
        });
        toast.error("标记失败，请重试");
        return;
      }
      router.refresh();
      toast.success(`已把 ${a.name} 的 ${n} 封来信标记为已分析`);
    });
  };

  /** 旗帜（反向）：恢复为未分析，AI 下次全量分析会按当前规则重新处理 */
  const revertAnalyzed = (a: AdvisorRow) => {
    if (a.analyzed === 0) return;
    const n = a.analyzed;
    start(async () => {
      const res = await fetch("/api/mail/mark-analyzed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ advisorId: a.id, revert: true }),
      })
        .then((r) => r.json())
        .catch(() => ({ ok: false }));
      if (!res.ok) {
        toast.error("恢复失败，请重试");
        return;
      }
      // 清掉「已标记」的乐观状态，角标随刷新立即恢复
      setCleared((prev) => {
        const next = new Set(prev);
        next.delete(a.id);
        return next;
      });
      router.refresh();
      toast.success(`已把 ${a.name} 的 ${n} 封来信恢复为未分析，AI 可重新分析`);
    });
  };

  const remove = () => {
    if (!pending) return;
    const row = pending;
    setPending(null);
    start(async () => {
      await deleteAdvisor(row.id);
      router.refresh();
      toast.success(`已删除 ${row.name}`);
    });
  };

  /** 未分析筛选 pill：宽列作为网格第八格，窄列固定为网格列宽与按钮同行 */
  const unanalyzedPill = (extra?: string) => (
    <Tip label="未读来信">
      <button
        onClick={() => setStage(stage === "unanalyzed" ? "" : "unanalyzed")}
        className={cn(
          "flex h-8 items-center justify-between gap-2 whitespace-nowrap rounded-lg border text-[12px] transition-colors duration-200",
          mailFor ? "px-2.5" : "px-2",
          stage === "unanalyzed"
            ? "border-red-200 bg-red-50 font-medium text-red-700"
            : "border-border-subtle text-neutral-600 hover:border-neutral-300",
          unanalyzedCount === 0 && stage !== "unanalyzed" && "opacity-45",
          extra,
        )}
      >
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 shrink-0 rounded-full bg-[#fa5151]" />
          未分析
        </span>
        <span className="tabular-nums opacity-60">{unanalyzedCount}</span>
      </button>
    </Tip>
  );

  /** 添加导师：宽列独占右侧，窄列与未读 pill 同排（绑定邮箱入口已移至侧栏抽屉底部） */
  const actionButtons = (
    <button
      onClick={() => setEditor({ mode: "new", school: "", college: "" })}
      className="flex h-9 items-center gap-1.5 rounded-lg bg-neutral-900 px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800"
    >
      <Plus size={14} /> 添加导师
    </button>
  );

  return (
    <div className="flex items-start gap-4">
      <div
        className={cn(
          "flex min-w-0 flex-col gap-3 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          mailFor ? "w-[340px] shrink-0" : "flex-1",
        )}
      >
        <Suspense fallback={null}>
          <SchoolParam
            onPick={(name) => {
              setQuery("");
              setStage("");
              setOpenSchools((prev) => new Set(prev).add(name));
              const first = all.find((g) => g.name === name)?.colleges[0];
              if (first) {
                setOpenColleges((prev) => new Set(prev).add(`${name}/${first.name}`));
                requestAnimationFrame(() =>
                  document
                    .getElementById(`advisor-school-${encodeURIComponent(name)}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                );
              }
            }}
          />
        </Suspense>

        {/* 工具行：搜索 + 筛选 + 操作。窄列时自然换行——搜索独占第一行、筛选两行均分、按钮靠右 */}
        <div className="flex flex-wrap items-center gap-2">
          <div className={mailFor ? "relative w-full" : "relative min-w-[200px] flex-1 sm:max-w-[300px]"}>
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜学校 / 学院 / 导师 / 方向 / 邮箱"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-8 pr-2 text-[12.5px] text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus:border-neutral-400"
            />
          </div>

          {/* 筛选 pill：grid 等宽（auto-fit 换行且每列等宽）。展开时七个小一些（72px 起），收起时 3 列 */}
          <div
            className={
              mailFor
                ? "grid w-full grid-cols-[repeat(auto-fit,minmax(86px,1fr))] gap-1.5"
                : "grid flex-1 grid-cols-[repeat(auto-fit,minmax(72px,1fr))] gap-1.5"
            }
          >
            <button
              onClick={() => setStage("")}
              className={cn(
                "flex h-8 items-center justify-between gap-2 whitespace-nowrap rounded-lg border text-[12px] transition-colors duration-200",
                mailFor ? "px-2.5" : "px-2",
                stage === ""
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-border-subtle text-neutral-600 hover:border-neutral-300",
              )}
            >
              <span className="flex items-center">全部</span>
              <span className="tabular-nums opacity-60">{searched.length}</span>
            </button>
            {ADVISOR_STAGES.map((s) => {
              const n = stageCount[s.key] ?? 0;
              const active = stage === s.key;
              return (
                <Tip key={s.key} label={s.hint}>
                  <button
                    onClick={() => setStage(active ? "" : s.key)}
                    className={cn(
                      "flex h-8 items-center justify-between gap-2 whitespace-nowrap rounded-lg border text-[12px] transition-colors duration-200",
                      mailFor ? "px-2.5" : "px-2",
                      active
                        ? cn("font-medium", stagePillClass(s.key))
                        : "border-border-subtle text-neutral-600 hover:border-neutral-300",
                      n === 0 && !active && "opacity-45",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={cn("size-1.5 shrink-0 rounded-full", stageBarClass(s.key))} />
                      {s.key}
                    </span>
                    <span className="tabular-nums opacity-60">{n}</span>
                  </button>
                </Tip>
              );
            })}
            {/* 窄列的未分析不进网格：放到下一行与按钮同排（宽度仍对齐网格列） */}
            {!mailFor ? unanalyzedPill() : null}
          </div>

          {mailFor ? (
            <div className="flex w-full items-center gap-1.5">
              {unanalyzedPill("w-[calc((100%_-_12px)/3)]")}
              <div className="ml-auto flex items-center gap-1.5">{actionButtons}</div>
            </div>
          ) : (
            <div className="ml-auto flex items-center gap-1.5">{actionButtons}</div>
          )}
        </div>

        {groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-200 bg-white py-16">
            <span className="text-[13px] text-neutral-500">
              {advisors.length === 0 ? "还没有存过导师" : "没有符合筛选条件的导师"}
            </span>
            {advisors.length === 0 ? (
              <span className="text-[11.5px] text-neutral-400">学校 · 学院 · 导师，按三级整理</span>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {groups.map((g) => {
              const open = forced || openSchools.has(g.name);
              return (
                <section
                  key={g.name}
                  id={`advisor-school-${encodeURIComponent(g.name)}`}
                  className="overflow-hidden rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-shadow duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:shadow-[0_12px_32px_-18px_rgba(16,24,40,0.22)]"
                >
                  {/* 一级：学校 */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleSchool(g.name)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggleSchool(g.name)}
                    className="flex cursor-pointer items-center gap-3 px-4 py-3 outline-none focus-visible:bg-neutral-50"
                  >
                    <span className={cn("h-5 w-[5px] shrink-0 rounded-full", STAGE_BAR[g.tone])} />
                    <span className="truncate text-[14px] font-semibold text-content-emphasis">{g.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">
                      {g.colleges.length} 个学院 · {g.count} 位
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      <StageDots school={g.name} rows={g.colleges.flatMap((c) => c.advisors)} tone={g.tone} />
                      <ChevronDown
                        size={15}
                        className={cn("text-neutral-300 transition-transform duration-300", open && "rotate-180")}
                      />
                    </span>
                  </div>

                  {open ? (
                    <div className="border-t border-neutral-100">
                      {g.colleges.map((c) => {
                        const key = `${g.name}/${c.name}`;
                        const cOpen = forced || openColleges.has(key);
                        return (
                          <div key={key}>
                            {/* 二级：学院 */}
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => toggleCollege(g.name, c.name)}
                              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggleCollege(g.name, c.name)}
                              className="group/col flex cursor-pointer items-center gap-2 bg-neutral-50/60 px-4 py-2 pl-6 outline-none transition-colors hover:bg-neutral-100 focus-visible:bg-neutral-100"
                            >
                              <ChevronRight
                                size={13}
                                className={cn(
                                  "shrink-0 text-neutral-400 transition-transform duration-300",
                                  cOpen && "rotate-90",
                                )}
                              />
                              <span className="truncate text-[12.5px] font-medium text-neutral-700">{c.name}</span>
                              <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">
                                {c.advisors.length} 位
                              </span>
                              <Tip label="新增">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditor({ mode: "new", school: g.name, college: c.name });
                                  }}
                                  className="ml-auto flex size-6 items-center justify-center rounded text-neutral-400 opacity-0 transition-all hover:bg-white hover:text-neutral-800 group-hover/col:opacity-100"
                                >
                                  <Plus size={13} />
                                </button>
                              </Tip>
                            </div>

                            {/* 三级：导师 */}
                            {cOpen
                              ? c.advisors.map((a) => (
                                  <AdvisorLine
                                    key={a.id}
                                    a={a}
                                    today={today}
                                    narrow={Boolean(mailFor)}
                                    unanalyzed={effUnanalyzed(a)}
                                    onOpen={() => {
                                      // 打开对话不清未分析角标；标记已分析只走行内旗帜
                                      if (a.email) setMailId(a.id);
                                      else setEditor({ mode: "edit", row: a });
                                    }}
                                    onEdit={() => setEditor({ mode: "edit", row: a })}
                                    onDelete={() => setPending(a)}
                                    onStage={(next) => setStageOf(a, next)}
                                    onMark={() => (a.unanalyzed > 0 ? markAnalyzed(a) : revertAnalyzed(a))}
                                  />
                                ))
                              : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}

        {editor ? (
          <AdvisorEditor
            state={editor}
            schools={[...new Set(all.map((g) => g.name))].filter((x) => x && x !== "未填学校")}
            colleges={Object.fromEntries(all.map((g) => [g.name, g.colleges.map((c) => c.name)]))}
            onSaved={({ school, college }) => {
              const s = schoolLabel(school);
              const c = collegeLabel(college);
              setOpenSchools((prev) => new Set(prev).add(s));
              setOpenColleges((prev) => new Set(prev).add(`${s}/${c}`));
            }}
            onClose={() => setEditor(null)}
          />
        ) : null}

        <ConfirmDialog
          open={pending !== null}
          title="删除这位导师？"
          subtitle={pending?.name}
          description="记录会直接从导师库移除，不能恢复。"
          onCancel={() => setPending(null)}
          onConfirm={remove}
        />
      </div>

      {/* 右侧对话栏：fixed 钉在视口（top 102 = 滚动区顶 78 + ContentShell 顶部留白 24，与工具行上缘对齐；
          改 ContentShell 顶部留白必须联动改这个值。左缘 = 列表列右缘 + gap，底/右随视口留 8px），
          页面滚动只滚左侧列表，对话栏与撰写栏纹丝不动；左缘 700 = 列表定宽 340 + 左侧 344 + 间距 16 */}
      {mailFor ? (
        <div className="fixed bottom-2 top-[102px] left-[700px] right-2 z-20 mx-auto hidden w-full max-w-[780px] lg:block">
          <MailPanel
            advisor={mailFor}
            onEdit={() => setEditor({ mode: "edit", row: mailFor })}
            onClose={() => setMailId(null)}
            onChanged={() => router.refresh()}
            initialDraft={mailDraft}
          />
        </div>
      ) : null}

      <AiDraftSheet open={aiOpen} onClose={() => setAiOpen(false)} onChanged={() => start(() => router.refresh())} />
    </div>
  );
}

/** 学校行右侧的状态分布：每个进度一个小点 + 数量（单校分布，横向加总等于顶部 pill） */
