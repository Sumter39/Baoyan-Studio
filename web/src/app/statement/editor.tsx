"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { usePaneLayout, SESSIONS_W } from "@/hooks/use-pane-layout";
import { useQuoteExcerpt } from "@/hooks/use-quote-excerpt";
import { ChatPanel } from "@/components/statement-chat";
import { DocPane } from "@/components/statement-doc-pane";
import { VersionGraphDialog } from "@/components/statement-graph";
import { StatementParams } from "@/components/statement-params";
import { CollapsedRail, sceneOf, SessionsPanel } from "@/components/statement-sessions";
import { type DropdownOption } from "@/components/ui/dropdown";
import { canonDocBlocks, canonDocDiffers, diffDocBlocks, docPlain } from "@/lib/doc-html";
import {
  INTERVIEW_DURATIONS,
  INTERVIEW_LANGS,
  PS_FOCUS,
  RECOMMEND_FOCUS,
  RECOMMEND_ROLES,
  REPLY_INTENTS,
  STATEMENT_SCENES,
  ACTION_LABEL,
  defaultTitle,
  factsBlock,
  profileCore,
  AI_TOOL_LABELS,
  extractStreamingDoc,
  formatToolDetail,
  interviewWordLimit,
  sceneMeta,
  type Attachment,
  type ParkedState,
  type ChatMsg,
  type CommitRow,
  type DocRow,
  type ExecEntry,
  type MailPreview,
  type MaterialFile,
  type StatementAward,
  type StatementExp,
  type StatementProfile,
  type StatementSceneKey,
  type ThoughtSeg,
} from "@/lib/statement";
import { collegeLabel, schoolLabel } from "@/lib/advisors";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft-store";
import { streamStatement, type ToolEvent } from "@/lib/statement-stream";
import {
  deleteDoc as deleteDocRequest,
  docAction,
  fetchCommits,
  fetchDocs,
  restoreDoc,
  saveDoc,
} from "@/lib/statement-client";
import { cn } from "@/lib/utils";

type Exp = StatementExp;
/** ask_user 运行快照的客户端宽松形状（服务端 AskSnapshot 的显示字段子集，Restore 用） */
type RunSnapshot = {
  scene?: string;
  thoughtSegs?: { text: string; ms?: number }[];
  frames?: { type?: string; phase?: string; name?: string; detail?: string; at?: string }[];
  pendingAsk?: { questions?: { question?: string; options?: string[]; multiSelect?: boolean }[] };
};
type Award = StatementAward;
type Target = { id: number; school: string; college: string; majorName: string; majorCode: string };
type Advisor = { id: number; name: string; title: string; school: string; college: string; email: string };

export function StatementEditor(props: Parameters<typeof StatementEditorInner>[0]) {
  return <StatementEditorInner {...props} />;
}

function StatementEditorInner({
  experiences,
  awards,
  targets,
  advisors,
  mails,
  materials,
  profile,
}: {
  experiences: Exp[];
  awards: Award[];
  targets: Target[];
  advisors: Advisor[];
  mails: MailPreview[];
  materials: MaterialFile[];
  profile: StatementProfile;
}) {
  const router = useRouter();

  // 三栏宽度（拖拽 + 吸附收起 + 位置记忆）
  const { sessionsWidth, sessionsCollapsed, setSessionsCollapsed, chatWidth, resizing, snapAnim, dragRef, workbenchRef, sessionsBoxRef, chatBoxRef, startDrag } = usePaneLayout();

  // —— 场景与上下文（场景由栏2导航的 ?scene= 驱动；useSearchParams 下沉到 SceneSync 叶子，避免编辑器主体被 Suspense 包裹）——
  const [scene, setScene] = useState<StatementSceneKey>("taocixin");
  const [advisorId, setAdvisorId] = useState<number | null>(null);
  // 目标导师三级联动的显式选择（空 = 跟随已选导师）
  const [selSchool, setSelSchool] = useState("");
  const [selCollege, setSelCollege] = useState("");
  const [targetId, setTargetId] = useState<number | null>(null);
  const [intent, setIntent] = useState<string>(REPLY_INTENTS[0]);
  const [replyNote, setReplyNote] = useState("");
  const [duration, setDuration] = useState<string>(INTERVIEW_DURATIONS[1]);
  const [language, setLanguage] = useState<string>(INTERVIEW_LANGS[0]);
  const [role, setRole] = useState<string>(RECOMMEND_ROLES[0]);
  const [focus, setFocus] = useState<string>(PS_FOCUS[2]);

  // —— 素材与参数 ——
  // —— 稿件 ——
  const [title, setTitle] = useState("");
  const [titleDirty, setTitleDirty] = useState(false);
  const [content, setContent] = useState("");
  const [streaming, setStreaming] = useState(false);
  /** 正在流式输出的动作（对话流占位卡展示用） */
  const [pendingAction, setPendingAction] = useState("");
  /** 本轮模型思考：streamPhase = thinking（思考流中）/ writing（正文流中），结束后复位 */
  const [liveThought, setLiveThought] = useState("");
  /** 流式中已完成的思考分段（续跑时 = 挂起轮既有段；新思考独立成块排在问答记录之后） */
  const [liveThoughtSegs, setLiveThoughtSegs] = useState<ThoughtSeg[]>([]);
  /** 本轮生成的终止开关（流式中停止方块触发） */
  const abortRef = useRef<AbortController | null>(null);
  const [streamPhase, setStreamPhase] = useState<"thinking" | "writing" | null>(null);
  /** 本轮执行记录（工具/询问）实时列表：流式期间渲染在思考块下方，完成随消息落库 */
  const [liveExec, setLiveExec] = useState<ExecEntry[]>([]);
  /** 挂起的询问：ask_user 暂停后的待答状态（快照在服务端草稿库，跨刷新/重启恢复） */
  const [parked, setParked] = useState<ParkedState | null>(null);
  /** 流式中的 agent 对话区文本（模型文本回复 = 对话区输出，不进正文） */
  const [liveText, setLiveText] = useState("");
  const [savedId, setSavedId] = useState<number | null>(null);
  // —— 划选摘录（仿 ZCode）：监听、限额与浮条都在 hook 里，正文传进去算段落号 ——
  const { selections, removeSelection, clearSelections, quotePickBar } = useQuoteExcerpt(content);
  // 换会话即换上下文 scope：划选引用清空（ZCode 同款）；有草稿则静默载入并回到编辑态。
  // 草稿不消费：留在草稿库，直到保存落库/显式丢弃/新一轮对话覆盖时才清——期间每次回来都能恢复
  useEffect(() => {
    clearSelections();
    let alive = true;
    const sid = savedId;
    // 挂起询问恢复：ask_user 暂停快照存服务端草稿库（跨刷新/重启存活），按帧序列重建执行记录
    if (sid === null) setParked(null);
    else {
      void loadDraft<RunSnapshot>(`statement-run-doc-${sid}`).then((d) => {
        if (!alive) return;
        const snap = d?.data;
        const qs = snap?.pendingAsk?.questions;
        if (!snap?.pendingAsk || !qs?.length) {
          setParked(null);
          return;
        }
        const exec: ExecEntry[] = [];
        for (const f of snap.frames ?? []) {
          if (f.type !== "tool" || !f.name) continue;
          const label = AI_TOOL_LABELS[f.name] ?? f.name;
          if (f.phase === "call") {
            if (f.name === "ask_user") {
              let question = f.detail ?? "";
              try {
                question = (JSON.parse(f.detail ?? "") as { question?: string }).question ?? question;
              } catch {}
              exec.push({ kind: "ask", label, detail: question, at: f.at ?? "" });
            } else exec.push({ kind: "tool", label, detail: formatToolDetail(f.detail), at: f.at ?? "" });
          } else if (f.phase === "result" || f.phase === "error") {
            const pend = [...exec].reverse().find((x) => x.kind === "tool" && x.label === label && !x.out);
            if (pend) {
              pend.out = f.phase === "error" ? `失败 · ${f.detail ?? "未知错误"}` : `取回 ${f.detail ?? 0} 字`;
              pend.tone = f.phase === "error" ? "fail" : "ok";
            }
          }
        }
        setParked({
          runKey: `statement-run-doc-${sid}`,
          questions: (snap.pendingAsk.questions ?? []).map((x) => ({ question: x.question ?? "", options: x.options ?? [], multiSelect: x.multiSelect === true })),
          thoughtSegs: (snap.thoughtSegs ?? []).map((t) => ({ text: t.text, ms: t.ms })),
          exec,
        });
      });
    }
    (async () => {
      // 迁移：旧 localStorage 草稿（路线 A 之前的存档）优先读取并清除
      let draftContent: string | null = null;
      if (sid !== null) {
        try {
          const raw = localStorage.getItem(`statement-draft-${sid}`);
          if (raw) {
            localStorage.removeItem(`statement-draft-${sid}`);
            const legacy = JSON.parse(raw) as { content?: string };
            if (legacy?.content?.trim()) draftContent = legacy.content;
          }
        } catch {}
      }
      if (draftContent === null && sid !== null) {
        const d = await loadDraft<{ content?: string }>(`statement-doc-${sid}`);
        if (d) {
          const c = d.data?.content ?? "";
          if (c.trim()) draftContent = c;
        }
      }
      if (!alive) return;
      const doc = sid !== null ? docs?.find((x) => x.id === sid) : undefined;
      if (draftContent && doc) {
        setContent(draftContent);
        editBaseRef.current = doc.content;
        setDocEditing(true);
      } else {
        setDocEditing(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId]);
  // 右栏成稿区 Word 式编辑：默认只读，点编辑进入；有改动保存键才可用（对比进入编辑时的快照）。
  // 编辑态在编辑器持有：切换会话要存草稿（stashDraft 依赖它），成稿区只渲染交互
  const [docEditing, setDocEditing] = useState(false);
  const editBaseRef = useRef("");
  // 脏检查与块级 diff 同源（canonDocBlocks 规范块序列）：可见的都算——文字增删、段内/行尾空格、
  // 段落拆合、空行增删，以及格式差异（加粗/斜体/下划线/删除线、对齐、列表/引用/标题结构）；
  // 不可见的归一化痕迹不算——块间残留空白、div/p 等价、属性剥除、空段占位 br、b≡strong
  const docDirty = docEditing && canonDocDiffers(editBaseRef.current, content);
  // 草稿写透：编辑态的改动防抖落草稿库——左侧导航是整页跳转，切走的钩子不会执行，
  // 只有随输入持续写透才能保证整页跳走也不丢。退出编辑态（无论保存/丢弃）即清草稿。
  useEffect(() => {
    if (savedId === null || !docEditing) return;
    const t = window.setTimeout(() => {
      if (docDirty) void saveDraft(`statement-doc-${savedId}`, { content });
      else void clearDraft(`statement-doc-${savedId}`);
    }, 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, docEditing, docDirty, savedId]);
  /** 版本图谱：当前会话的 commit 链与 HEAD（服务端落库时自动记 commit） */
  const [commits, setCommits] = useState<CommitRow[] | null>(null);
  const [headId, setHeadId] = useState<number | null>(null);
  /** 待确认的恢复目标 */
  const [confirmRestore, setConfirmRestore] = useState<CommitRow | null>(null);
  /** 版本图谱弹窗 */
  const [graphOpen, setGraphOpen] = useState(false);
  /** 多轮对话记录：user 指令 + assistant 产出，载入会话时恢复 */
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  /** 事实锁已认可的数字（白名单） */
  const [approved, setApproved] = useState<string[]>([]);
  /** 本轮生成中工具取回内容的快照（事实锁已溯源基线之一，随 facts JSON 落库） */
  const [toolFacts, setToolFacts] = useState("");
  /** 勾选的经历/荣誉：限定 AI 写进正文的展示范围（投其所好）；事实锁基线不受此限。默认全不勾，由用户自己选 */
  const [expIds, setExpIds] = useState<number[]>([]);
  const [awdIds, setAwdIds] = useState<number[]>([]);

  // —— 文书清单 ——
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);

  const meta = sceneMeta(scene);
  const sceneKey = meta.key;
  // 导师按 学校 → 学院 → 名字 排序（键控：显示标签 ≠ 提交 id）
  const sortedAdvisors = useMemo(
    () =>
      [...advisors].sort(
        (a, b) =>
          (a.school || "").localeCompare(b.school || "") ||
          (a.college || "").localeCompare(b.college || "") ||
          a.name.localeCompare(b.name),
      ),
    [advisors],
  );
  const advisor = useMemo(() => advisors.find((a) => a.id === advisorId) ?? null, [advisorId, advisors]);
  // 目标导师三级联动的当前值：显式选择优先，否则跟随已选导师（载入会话自动带出学校/学院）
  const curSchool = selSchool || (advisor ? schoolLabel(advisor.school) : "");
  const curCollege = curSchool
    ? selCollege || (advisor && schoolLabel(advisor.school) === curSchool ? collegeLabel(advisor.college) : "")
    : "";
  const schoolOptions = useMemo<DropdownOption[]>(
    () =>
      [...new Set(advisors.map((a) => schoolLabel(a.school)))]
        .sort((x, y) => x.localeCompare(y))
        .map((s) => ({ value: s, label: s })),
    [advisors],
  );
  const collegeOptions = useMemo<DropdownOption[]>(
    () =>
      [...new Set(sortedAdvisors.filter((a) => schoolLabel(a.school) === curSchool).map((a) => collegeLabel(a.college)))]
        .sort((x, y) => x.localeCompare(y))
        .map((c) => ({ value: c, label: c })),
    [sortedAdvisors, curSchool],
  );
  const advisorOptions = useMemo<DropdownOption[]>(
    () =>
      sortedAdvisors
        .filter((a) => schoolLabel(a.school) === curSchool && collegeLabel(a.college) === curCollege)
        .map((a) => ({ value: String(a.id), label: a.title ? `${a.name} · ${a.title}` : a.name })),
    [sortedAdvisors, curSchool, curCollege],
  );
  const targetOptions = useMemo<DropdownOption[]>(
    () =>
      targets.map((t) => ({
        value: String(t.id),
        label: t.majorName || t.majorCode ? `${t.school} · ${t.majorName || t.majorCode}` : t.school,
      })),
    [targets],
  );
  const target = useMemo(() => targets.find((t) => t.id === targetId) ?? null, [targetId, targets]);
  const sceneDocs = useMemo(() => (docs ?? []).filter((d) => d.scene === scene), [docs, scene]);

  // 三级联动选人：上级变化即作废下级已选（同校导师则保留）；选定导师后清显式选择，跟随导师回显
  const pickSchool = (v: string) => {
    setSelSchool(v);
    setSelCollege("");
    setAdvisorId((cur) => (cur !== null && advisor && schoolLabel(advisor.school) === v ? cur : null));
  };
  const pickCollege = (v: string) => {
    setSelCollege(v);
    setAdvisorId((cur) =>
      cur !== null && advisor && schoolLabel(advisor.school) === curSchool && collegeLabel(advisor.college) === v
        ? cur
        : null,
    );
  };
  const pickAdvisor = (v: string) => {
    setAdvisorId(Number(v));
    setSelSchool("");
    setSelCollege("");
  };

  // 顶栏只读标题：无手改时跟随场景/目标自动生成
  const displayTitle = title || defaultTitle(scene, { advisorName: advisor?.name, school: target?.school, profileName: profile.name });

  // 回复场景的素材是往来邮件而非经历/荣誉：素材勾选与事实注入都对 reply 关闭
  const useMaterials = sceneKey !== "reply";

  // 回复场景：带入所选导师的最近 3 封往来（旧 → 新，与生成时服务端装配一致）
  const threadMails = useMemo(() => {
    const list = mails.filter((m) => m.advisorId === advisorId);
    return list.slice(0, 3).reverse();
  }, [mails, advisorId]);

  // 面试篇幅：按时长与语言折算，不给手选
  const interviewWords = useMemo(() => interviewWordLimit(duration, language), [duration, language]);

  // 写作素材块（勾选子集）：随生成请求下发，限定展示范围
  const scopeFacts = useMemo(
    () =>
      factsBlock({
        profile: profileCore(profile),
        experiences: useMaterials ? experiences.filter((e) => expIds.includes(e.id)) : [],
        awards: useMaterials ? awards.filter((a) => awdIds.includes(a.id)) : [],
      }),
    [profile, experiences, awards, useMaterials, expIds, awdIds],
  );
  // 事实源全量文本（档案全集 + 全部经历/荣誉）：事实锁只锚定真实性，不受勾选影响
  const fullFactsText = useMemo(
    () => factsBlock({ profile, experiences, awards }),
    [profile, experiences, awards],
  );

  const canGenerate =
    !streaming && (!meta.needAdvisor || !!advisorId) && (!meta.needTarget || !!targetId);

  // 栏2导航改 ?scene= 时跟随切换（SceneSync 叶子负责读取参数，编辑器主体不被 Suspense 包裹）
  useEffect(() => {
    const next = sceneOf(new URLSearchParams(window.location.search).get("scene"));
    setScene((cur) => (cur === next ? cur : next));
  }, []);

  // 场景位置记忆：切换即落盘；不带 ?scene= 进入时恢复上次所在场景（没来过则默认套磁信）。
  // 写入跳过挂载首跑——首跑时 scene 还是初始默认值，会抢先覆盖待恢复的记忆
  const sceneMemRef = useRef(false);
  useEffect(() => {
    if (!sceneMemRef.current) {
      sceneMemRef.current = true;
      return;
    }
    localStorage.setItem("statement-scene", scene);
  }, [scene]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("scene")) return;
    const last = localStorage.getItem("statement-scene");
    if (last && STATEMENT_SCENES.some((s) => s.key === last) && last !== "taocixin") {
      router.replace(`/statement?scene=${last}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 场景切换：标题未手改时跟随默认
  useEffect(() => {
    if (!titleDirty)
      setTitle(defaultTitle(scene, { advisorName: advisor?.name, school: target?.school, profileName: profile.name }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, advisorId, targetId]);

  // 会话清单：失败静默会让「进入板块自动落会话」整链失效（docs 恒 null → 自动载入 effect
  // 永远早退，界面表现为空清单+空会话），所以失败要重试而不是吞掉
  const docsRef = useRef<DocRow[] | null>(docs);
  docsRef.current = docs;
  const loadDocs = (retry = 0): void => {
    fetchDocs()
      .then((list) => setDocs(list))
      .catch(() => {
        if (retry < 2) window.setTimeout(() => loadDocs(retry + 1), 1200 * (retry + 1));
      });
  };
  useEffect(() => {
    void loadDocs();
    // 挂载看门狗：清单 5 秒还没到位（请求挂起/整链失败）就再拉一次
    const t = window.setTimeout(() => {
      if (docsRef.current === null) loadDocs();
    }, 5000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 当前会话的版本图谱（commit 链 + HEAD）
  const loadCommits = (docId: number) => {
    fetchCommits(docId)
      .then(({ commits: list, headId: head }) => {
        setCommits(list);
        setHeadId(head);
      })
      .catch(() => {});
  };

  // —— 会话自动落库：有 savedId 延续当前会话，否则新建；lastAction 统一记「对话」（传 null 则不动）。
  //     返回会话 id（生成前 ensureDoc 用——ask_user 暂停快照按 docId 键控，runKey 必须在生成前稳定）——
  const persistDraft = async (text: string, msgs: ChatMsg[], lastAction: string | null = "chat", toolFactsOverride?: string): Promise<number | null> => {
    // 正文为空（如本轮是询问卡）时沿用现有正文，只同步对话记录
    const body = text.trim() ? text : content;
    // diff 与加减数同源：按规范块序列对 HEAD 计算，随请求上送
    const headCommit = (commits ?? []).find((c) => c.id === headId);
    const hunks = headCommit ? diffDocBlocks(headCommit.content, body) : [];
    const res = await saveDoc({
      id: savedId,
      scene,
      title: title || defaultTitle(scene, { advisorName: advisor?.name, school: target?.school, profileName: profile.name }),
      content: body,
      facts: {
        expIds: useMaterials ? expIds : [],
        awdIds: useMaterials ? awdIds : [],
        approved,
        toolFacts: toolFactsOverride ?? toolFacts,
        intent,
        duration,
        language,
        role,
        focus,
      },
      messages: msgs,
      // 本轮 assistant 消息在落库 messages（截尾 40 条后）中的下标，图谱节点回跳对话用
      messageIndex: msgs.slice(-40).length - 1,
      patch: hunks,
      additions: hunks.filter((h) => h.type === "add").length,
      deletions: hunks.filter((h) => h.type === "del").length,
      advisorId: meta.needAdvisor ? advisorId : null,
      targetId: meta.needTarget ? targetId : null,
      ...(lastAction === null ? {} : { lastAction }),
    });
    if (res?.ok) {
      setSavedId(res.doc.id);
      // 对话轮落库后旧草稿即过时，清掉
      void clearDraft(`statement-doc-${res.doc.id}`);
      void loadDocs();
      void loadCommits(res.doc.id);
      return res.doc.id;
    }
    return null;
  };

  // —— 就地编辑历史消息：只改这一条记录并落库；正文不变 → 不产生新节点、不重新生成 ——
  const editMessage = (idx: number, text: string) => {
    const next = messages.map((m, i) => (i === idx ? { ...m, content: text } : m));
    setMessages(next);
    void persistDraft(content, next, null);
  };

  // —— 对话驱动生成（流式）：AI 解读用户意图后直接生成/修改；意图不清模型调用 ask_user，
  //     运行暂停在快照上（parked 帧渲染待答表单），回答后 resumeAsk 续跑同一回合 ——
  /** onTool 共享工厂：call 入列（ask_user → ask 条目；write_doc → 写入邮件条目）、result/error 回填最近同工具未决条目 */
  const makeOnTool = (execLocal: ExecEntry[]) => (ev: ToolEvent) => {
    const label = AI_TOOL_LABELS[ev.name] ?? ev.name;
    if (ev.name === "ask_user" && ev.phase === "call") {
      let q = ev.detail ?? "";
      try {
        const j = JSON.parse(ev.detail ?? "") as { questions?: { question?: string }[] };
        if (j.questions?.length) q = `${j.questions.length} 题：${j.questions.map((x) => x.question).join(" / ")}`;
      } catch {}
      execLocal.push({ kind: "ask", label, detail: q.length > 80 ? `${q.slice(0, 80)}…` : q, at: new Date().toISOString() });
    } else if (ev.phase === "call") {
      execLocal.push({ kind: "tool", label, detail: formatToolDetail(ev.detail), at: new Date().toISOString() });
    } else {
      const pending = [...execLocal].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
      if (pending) {
        pending.out = ev.phase === "error" ? `失败 · ${ev.detail ?? "未知错误"}` : `取回 ${ev.detail ?? 0} 字`;
        pending.tone = ev.phase === "error" ? "fail" : "ok";
      }
    }
    setLiveExec([...execLocal]);
  };

  /** 终止本轮生成（流式中停止方块；挂起态无流可停） */
  const stopStreaming = () => abortRef.current?.abort();

  const generate = async (instruction: string, attachments: Attachment[] = [], quote: string | null = null) => {
    if (streaming || parked || !canGenerate || !instruction.trim()) return;
    const prev = content;
    setStreaming(true);
    setPendingAction("对话");
    setApproved([]);
    // 工具快照按会话累计：上一轮查过的数字在本轮（含重载后）依然算已溯源
    const baseToolFacts = toolFacts;
    /** 本轮执行记录：call 时入列，result/error 回填结果（实时进 liveExec，完成随消息落库） */
    const execLocal: ExecEntry[] = [];
    let factsExtraLocal = "";
    const baseMessages: ChatMsg[] = [
      ...messages,
      { role: "user", at: new Date().toISOString(), content: instruction.trim() },
    ];
    setMessages(baseMessages);
    try {
      // 生成前无条件落库本轮指令：ask_user 暂停后刷新/退出，指令必须已在库里（不回答也不丢）
      const sid = await persistDraft(content, baseMessages, null);
      if (sid === null) return;
      const runKey = `statement-run-doc-${sid}`;
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      let chatText = "";
      let docRaw = "";
      let docContent: string | null = null;
      // SSE 分帧：reasoning = 思考流，text = agent 对话区输出，doc = write_doc 写入的正文
      let thought = "";
      let thoughtStart: number | null = null;
      let thoughtMs: number | null = null;
      const ac = new AbortController();
      abortRef.current = ac;
      const end = await streamStatement(
        {
          scene,
          docId: sid ?? undefined,
          runKey,
          advisorId: meta.needAdvisor ? advisorId : null,
          targetId: meta.needTarget ? targetId : null,
          wordLimit: sceneKey === "interview" ? interviewWords : undefined,
          intent: scene === "reply" ? intent : undefined,
          duration: scene === "interview" ? duration : undefined,
          language: scene === "interview" ? language : undefined,
          role: scene === "recommend" ? role : undefined,
          focus: scene === "ps" || scene === "recommend" ? focus : undefined,
          instruction,
          attachments,
          quote: quote ?? undefined,
          messages,
          expIds: useMaterials ? expIds : [],
          awdIds: useMaterials ? awdIds : [],
          current: content.trim() || undefined,
        },
        {
          onReasoning: (delta) => {
            if (thoughtStart === null) {
              thoughtStart = Date.now();
              setStreamPhase("thinking");
            }
            thought += delta;
            setLiveThought(thought);
          },
          onTool: makeOnTool(execLocal),
          onText: (delta) => {
            if (thoughtStart !== null && thoughtMs === null) {
              thoughtMs = Date.now() - thoughtStart;
              setStreamPhase("writing");
            }
            chatText += delta;
            setLiveText(chatText);
          },
          onDocDelta: (delta) => {
            docRaw += delta;
            setContent(extractStreamingDoc(docRaw));
          },
          onDoc: (content) => {
            docRaw = "";
            docContent = content;
            setContent(content);
          },
          onParked: (info) => {
            // ask_user 暂停：快照已落草稿库，本回合停在这里等回答（不产生 assistant 消息、不发对话）；
            // 本回合若已写入过邮件先落库（图上留节点），刷新后邮件区不丢
            if (docContent !== null) void persistDraft(docContent, baseMessages, "chat");
            setParked({
              runKey: info.runKey,
              questions: info.questions,
              thoughtSegs: thought.trim()
                ? [{ text: thought, ms: Math.max(1000, thoughtMs ?? (thoughtStart !== null ? Date.now() - thoughtStart : 0)) }]
                : [],
              exec: [...execLocal],
            });
            setContent(docContent ?? prev);
          },
          onDone: (factsExtra) => {
            // 本地同步持有快照：persistDraft 紧随流结束，读 state 会拿到旧闭包值
            factsExtraLocal = factsExtra ?? "";
            setToolFacts(`${baseToolFacts}\n${factsExtraLocal}`);
          },
        },
        ac.signal,
      );
      // parked = ask_user 暂停：运行停在快照上，本回合没有产出，不走收尾落库（回答后 resumeAsk 续跑）
      if (end === "parked") return;
      // 终止收尾：局部产出照常落库，末尾追加「对话已中止」事件行（ZCode workStatus.interrupted 同语义）
      if (ac.signal.aborted) {
        const note = chatText.trim();
        const segs: ThoughtSeg[] = thought.trim()
          ? [{ text: thought, ms: Math.max(1000, thoughtMs ?? (thoughtStart !== null ? Date.now() - thoughtStart : 0)) }]
          : [];
        const toolFactsNow = factsExtraLocal ? `${baseToolFacts}\n${factsExtraLocal}` : baseToolFacts;
        const finalMessages: ChatMsg[] = [
          ...baseMessages,
          {
            role: "assistant",
            at: new Date().toISOString(),
            content: "",
            ...(note ? { note } : {}),
            action: "chat",
            ...(execLocal.length ? { exec: [...execLocal] } : {}),
            ...(segs.length ? { thoughtSegs: segs } : {}),
          },
          { role: "system", at: new Date().toISOString(), content: "对话已中止" },
        ];
        setMessages(finalMessages);
        void persistDraft(docContent ?? prev, finalMessages, "chat", toolFactsNow);
        return;
      }
      // 秒表口径对齐 ZCode：思考阶段墙钟，秒级向上取整；思考全文保持纯 reasoning（工具活动在执行记录里）
      const thoughtField = thought.trim()
        ? { thoughtSegs: [{ text: thought, ms: Math.max(1000, thoughtMs ?? (thoughtStart !== null ? Date.now() - thoughtStart : 0)) }] as ThoughtSeg[] }
        : {};
      const toolFactsNow = factsExtraLocal ? `${baseToolFacts}\n${factsExtraLocal}` : baseToolFacts;
      const note = chatText.trim();
      const finalMessages: ChatMsg[] = [
        ...baseMessages,
        {
          role: "assistant",
          at: new Date().toISOString(),
          content: "",
          ...(note ? { note } : {}),
          action: "chat",
          ...(execLocal.length ? { exec: [...execLocal] } : {}),
          ...thoughtField,
        },
      ];
      setMessages(finalMessages);
      void persistDraft(docContent ?? prev, finalMessages, "chat", toolFactsNow);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "生成失败");
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setPendingAction("");
      setStreamPhase(null);
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      setLiveExec([]);
    }
  };

  // —— ASK 续跑（ZCode 同机制）：答案作为 ask_user 工具结果注入服务端快照，重建对话前缀后续跑同一回合；
  //     不产生用户气泡；续跑产生的新思考是独立分段（ZCode：问答记录下另开思考块）；链式追问同样支持 ——
  const resumeAsk = async (p: ParkedState, answers: { question: string; answer: string }[]) => {
    if (streaming) return;
    const baseToolFacts = toolFacts;
    // 一次 ask_user 调用按题拆成 N 条执行记录，答案逐题回填
    const execLocal: ExecEntry[] = p.exec.flatMap((e) => {
      if (e.kind !== "ask") return [e];
      return p.questions.map((q) => ({
        kind: "ask" as const,
        label: "意图澄清",
        detail: q.question,
        out: `已回答：${answers.find((x) => x.question === q.question)?.answer || "（未回答）"}`,
        tone: "ask" as const,
        at: e.at,
      }));
    });
    setParked(null);
    setStreaming(true);
    setPendingAction("对话");
    let factsExtraLocal = "";
    try {
      // 新思考渲染为独立块：既有分段挂在上文，本段从空开始流式（ZCode：问答记录下另开思考块）
      setLiveThought("");
      setLiveThoughtSegs(p.thoughtSegs);
      setLiveText("");
      let thought = "";
      let thoughtStart: number | null = null;
      let thoughtMs: number | null = null;
      let chatText = "";
      let docRaw = "";
      let docContent: string | null = null;
      const roundPrev = content;
      const ac = new AbortController();
      abortRef.current = ac;
      const end = await streamStatement(
        {
          scene,
          docId: savedId ?? undefined,
          advisorId: meta.needAdvisor ? advisorId : null,
          targetId: meta.needTarget ? targetId : null,
          wordLimit: sceneKey === "interview" ? interviewWords : undefined,
          intent: scene === "reply" ? intent : undefined,
          duration: scene === "interview" ? duration : undefined,
          language: scene === "interview" ? language : undefined,
          role: scene === "recommend" ? role : undefined,
          focus: scene === "ps" || scene === "recommend" ? focus : undefined,
          resume: { runKey: p.runKey, answer: answers.map((a, i) => `${i + 1}. ${a.question}\n答：${a.answer || "（未回答）"}`).join("\n") },
        },
        {
          onReasoning: (delta) => {
            if (thoughtStart === null) {
              thoughtStart = Date.now();
              setStreamPhase("thinking");
            }
            thought += delta;
            setLiveThought(thought);
          },
          onTool: makeOnTool(execLocal),
          onText: (delta) => {
            if (thoughtStart !== null && thoughtMs === null) {
              thoughtMs = Date.now() - thoughtStart;
              setStreamPhase("writing");
            }
            chatText += delta;
            setLiveText(chatText);
          },
          onDocDelta: (delta) => {
            docRaw += delta;
            setContent(extractStreamingDoc(docRaw));
          },
          onDoc: (content) => {
            docRaw = "";
            docContent = content;
            setContent(content);
          },
          onParked: (info) => {
            // 链式追问：续跑中再次 ask，挂到新快照上继续等；已写邮件先落库
            if (docContent !== null) void persistDraft(docContent, messages, "chat");
            setParked({
              runKey: info.runKey,
              questions: info.questions,
              thoughtSegs: [...p.thoughtSegs, ...(thought.trim() ? [{ text: thought, ms: thoughtMs ?? (thoughtStart !== null ? Date.now() - thoughtStart : undefined) }] : [])],
              exec: [...execLocal],
            });
          },
          onDone: (factsExtra) => {
            factsExtraLocal = factsExtra ?? "";
            setToolFacts(factsExtraLocal ? `${baseToolFacts}\n${factsExtraLocal}` : baseToolFacts);
          },
        },
        ac.signal,
      );
      // 链式追问：续跑中再次 ask 时这里也走 parked 早退——不落库、不清快照（已被新快照覆盖）
      if (end === "parked") return;
      // 终止收尾：局部产出照常落库，末尾追加「对话已中止」事件行（挂起轮的既有思考分段一并保留）
      if (ac.signal.aborted) {
        const note = chatText.trim();
        const abortSegs: ThoughtSeg[] = [
          ...p.thoughtSegs,
          ...(thought.trim() ? [{ text: thought, ms: Math.max(1000, thoughtMs ?? (thoughtStart !== null ? Date.now() - thoughtStart : 0)) }] : []),
        ];
        const finalMessages: ChatMsg[] = [
          ...messages,
          {
            role: "assistant",
            at: new Date().toISOString(),
            content: "",
            ...(note ? { note } : {}),
            action: "chat",
            ...(execLocal.length ? { exec: [...execLocal] } : {}),
            ...(abortSegs.length ? { thoughtSegs: abortSegs } : {}),
          },
          { role: "system", at: new Date().toISOString(), content: "对话已中止" },
        ];
        setMessages(finalMessages);
        void persistDraft(docContent ?? roundPrev, finalMessages, "chat", factsExtraLocal ? `${baseToolFacts}\n${factsExtraLocal}` : baseToolFacts);
        return;
      }
      const segs: ThoughtSeg[] = [
        ...p.thoughtSegs,
        ...(thought.trim() ? [{ text: thought, ms: Math.max(1000, thoughtMs ?? (thoughtStart !== null ? Date.now() - thoughtStart : 0)) }] : []),
      ];
      const note = chatText.trim();
      const finalMessages: ChatMsg[] = [
        ...messages,
        {
          role: "assistant",
          at: new Date().toISOString(),
          content: "",
          ...(note ? { note } : {}),
          action: "chat",
          ...(execLocal.length ? { exec: [...execLocal] } : {}),
          ...(segs.length ? { thoughtSegs: segs } : {}),
        },
      ];
      setMessages(finalMessages);
      void persistDraft(docContent ?? roundPrev, finalMessages, "chat", factsExtraLocal ? `${baseToolFacts}\n${factsExtraLocal}` : baseToolFacts);
      void clearDraft(p.runKey);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "续跑失败");
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setPendingAction("");
      setStreamPhase(null);
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      setLiveExec([]);
    }
  };

  // 旧数据栈顶询问（[ASK] 文本协议时代遗留）的一次作答：回写答案进消息，答案作为普通指令发起新一轮
  const answerLegacyAsk = (mi: number, answer: string) => {
    if (streaming) return;
    const next = messages.map((m, idx) =>
      idx === mi && m.ask && !m.ask.answer ? { ...m, ask: { ...m.ask, answer, answeredAt: new Date().toISOString() } } : m,
    );
    setMessages(next);
    void persistDraft(content, next, "chat");
    void generate(answer);
  };

  // —— 保存 / 加载 / 删除 / 新建 ——
  const save = async (): Promise<boolean> => {
    if (!content.trim()) return false;
    // 手动编辑入档：连续编辑算同一次——上一条消息已是本事件行且 HEAD 还是编辑节点时复用它，
    // 服务端把新内容并进 HEAD；正文与 HEAD 规范块序列相同（改了又改回）则不插行，图谱也不出节点。
    // 连续编辑合并为一个图谱节点：紧邻的上一次编辑已插过标记行时不再重复（一次连续编辑 = 一节点 = 一标记）
    const headCommit = (commits ?? []).find((c) => c.id === headId);
    const headContent = headCommit?.content;
    // 有无 diff 与加减数同源：都按规范块序列的块级 diff 判定/计算，随请求上送服务端存储
    const changed = headContent == null || canonDocDiffers(headContent, content);
    const lastMsg = messages[messages.length - 1];
    const consecutive =
      changed && lastMsg?.role === "system" && lastMsg.content === "邮件已手动编辑" && headCommit?.action === "save";
    const msgs: ChatMsg[] = changed && !consecutive
      ? [...messages, { role: "system", at: new Date().toISOString(), content: "邮件已手动编辑" }]
      : messages;
    // diff 基线：并入连续编辑 = 该编辑链开始前的版本（HEAD 编辑节点的父），否则 = HEAD
    const baseCommit =
      consecutive && headCommit?.parentId != null
        ? (commits ?? []).find((c) => c.id === headCommit.parentId)
        : headCommit;
    const hunks = baseCommit ? diffDocBlocks(baseCommit.content, content) : [];
    const res = await saveDoc({
      id: savedId,
      scene,
      title: title || defaultTitle(scene, { advisorName: advisor?.name, school: target?.school, profileName: profile.name }),
      content,
      messages: msgs,
      messageIndex: changed ? msgs.slice(-40).length - 1 : undefined,
      patch: hunks,
      additions: hunks.filter((h) => h.type === "add").length,
      deletions: hunks.filter((h) => h.type === "del").length,
      recordCommit: changed,
      facts: {
        expIds: useMaterials ? expIds : [],
        awdIds: useMaterials ? awdIds : [],
        approved,
        toolFacts,
        intent,
        duration,
        language,
        role,
        focus,
      },
      advisorId: meta.needAdvisor ? advisorId : null,
      targetId: meta.needTarget ? targetId : null,
    });
    if (res.ok) {
      toast.success("邮件已保存");
      // 落库后草稿即过时，清掉
      if (savedId !== null) void clearDraft(`statement-doc-${savedId}`);
      setMessages(msgs);
      setSavedId(res.doc.id);
      void loadDocs();
      void loadCommits(res.doc.id);
      return true;
    }
    toast.error(res.error ?? "保存失败");
    return false;
  };

  // —— 切换会话/板块时的未保存改动：存为草稿（服务端专用草稿库，不进正文与版本链），
  //     回到该会话时静默载入并回到编辑态（savedId effect）——既不默认丢失也不默认入档 ——
  const stashDraft = () => {
    if (savedId === null || !docEditing || !docDirty) return;
    void saveDraft(`statement-doc-${savedId}`, { content });
    toast("未保存的修改已存为草稿", { duration: 4000 });
  };

  const loadDoc = (d: DocRow) => {
    // 此刻 content 还是旧会话的：先把未保存改动存为草稿，再替换（回到该会话时由 savedId effect 静默恢复）
    stashDraft();
    const next = sceneMeta(d.scene).key;
    if (d.archivedAt) void archiveDoc(d.id, false);
    setScene(next);
    router.replace(`/statement?scene=${next}`);
    setAdvisorId(d.advisorId);
    setTargetId(d.targetId);
    setTitle(d.title);
    setTitleDirty(true);
    setContent(d.content);
    setSavedId(d.id);
    void loadCommits(d.id);
    const msgs = JSON.parse(d.messages || "[]");
    setMessages(
      Array.isArray(msgs)
        ? msgs.filter((m: ChatMsg) => m && (m.role === "user" || m.role === "assistant" || m.role === "system") && typeof m.content === "string")
        : [],
    );
    const f = JSON.parse(d.facts || "{}");
    setExpIds(f.expIds ?? []);
    setAwdIds(f.awdIds ?? []);
    setApproved(f.approved ?? []);
    setToolFacts(typeof f.toolFacts === "string" ? f.toolFacts : "");
    if (typeof f.intent === "string" && REPLY_INTENTS.includes(f.intent)) setIntent(f.intent);
    setReplyNote("");
    if (typeof f.duration === "string" && INTERVIEW_DURATIONS.includes(f.duration)) setDuration(f.duration);
    if (typeof f.language === "string" && INTERVIEW_LANGS.includes(f.language)) setLanguage(f.language);
    if (typeof f.role === "string" && RECOMMEND_ROLES.includes(f.role)) setRole(f.role);
    if (typeof f.focus === "string" && (PS_FOCUS.includes(f.focus) || RECOMMEND_FOCUS.includes(f.focus))) setFocus(f.focus);
  };

  // 进入某板块（首进 / 换场景）自动落到该板块的最近一条未存档会话；没有历史就给全新空会话
  // （级联同样清空）。仅在场景变化时动作：清单刷新（置顶/重命名/生成落库）不打扰当前会话，
  // 「开启新对话」后的空会话因此得以保留。
  const prevSceneRef = useRef<StatementSceneKey | null>(null);
  useEffect(() => {
    if (!docs) return;
    const sceneChanged = prevSceneRef.current !== scene;
    prevSceneRef.current = scene;
    if (!sceneChanged) return;
    const cur = savedId !== null ? docs.find((d) => d.id === savedId) : undefined;
    if (cur && cur.scene === scene) return;
    const latest = docs
      .filter((d) => d.scene === scene && !d.archivedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (latest) loadDoc(latest);
    else newDoc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, docs]);

  const deleteDoc = async (id: number) => {
    await deleteDocRequest(id);
    if (savedId === id) setSavedId(null);
    void loadDocs();
  };

  const archiveDoc = async (id: number, archive: boolean) => {
    await docAction(id, archive ? "archive" : "unarchive");
    void loadDocs();
  };

  // 行内重命名：列表条目直接改标题；若正在编辑当前会话，顶栏标题同步
  const renameDoc = async (id: number, title: string) => {
    const t = title.trim();
    if (!t) return;
    await docAction(id, "rename", { title: t });
    if (savedId === id) {
      setTitle(t);
      setTitleDirty(true);
    }
    void loadDocs();
  };

  const pinDoc = async (id: number, pin: boolean) => {
    await docAction(id, pin ? "pin" : "unpin");
    void loadDocs();
  };

  const newDoc = () => {
    stashDraft();
    setContent("");
    setSavedId(null);
    setCommits(null);
    setHeadId(null);
    setMessages([]);
    setApproved([]);
    setToolFacts("");
    setExpIds([]);
    setAwdIds([]);
    setTitleDirty(false);
    // 新对话不继承任何目标：右侧学校/学院/导师与目标院校全部清空，由用户重新选
    setAdvisorId(null);
    setSelSchool("");
    setSelCollege("");
    setTargetId(null);
    setTitle(defaultTitle(scene, { profileName: profile.name }));
  };

  // —— 版本图谱：恢复正文到目标节点（对话不动，恢复本身也记一条 commit）——
  /** 恢复目标的展示文案：顺恢复链找到内容源头——源头是编辑节点写「编辑」，
      是对话/初始节点写生成指令；取不到就返回 null（不兜底塞内容） */
  const restoreTargetText = (c: CommitRow): string | null => {
    let node = c;
    while (node.action === "restore" && node.parentId != null) {
      const p = (commits ?? []).find((x) => x.id === node.parentId);
      if (!p) break;
      node = p;
    }
    if (node.action === "save") return ACTION_LABEL.save;
    if (node.messageIndex != null) {
      const user = messages[node.messageIndex - 1];
      if (user?.role === "user" && user.content.trim()) {
        const text = user.content.replace(/\s+/g, " ").trim();
        return text.length > 42 ? `${text.slice(0, 42)}…` : text;
      }
    }
    return null;
  };
  const restoreCommit = async (c: CommitRow) => {
    if (!savedId) return;
    // 恢复入档：对话里插一条事件行并挂到恢复节点（对比框 = 恢复前 → 恢复到的版本）。
    // 加减数与 patch 由客户端按规范块序列算好上送；恢复到内容一致的版本 = 无 diff，HEAD 指回目标即可不记节点
    const head = (commits ?? []).find((x) => x.id === headId);
    const hunks = diffDocBlocks(head?.content ?? "", c.content);
    const msgs: ChatMsg[] = [...messages, { role: "system", at: new Date().toISOString(), content: "邮件已恢复" }];
    const res = await restoreDoc(
      savedId,
      c.id,
      { patch: hunks, additions: hunks.filter((h) => h.type === "add").length, deletions: hunks.filter((h) => h.type === "del").length },
      msgs,
      msgs.slice(-40).length - 1,
    );
    if (res.ok && res.unchanged) {
      void loadCommits(savedId); // 内容一致：HEAD 指回目标即可（图谱上不新增节点）
      return;
    }
    if (res.ok) {
      setContent(res.doc.content);
      setMessages(msgs);
      void clearDraft(`statement-doc-${savedId}`); // 恢复覆盖了未保存草稿，作废
      void loadDocs();
      void loadCommits(savedId);
    } else {
      toast.error(res.error ?? "恢复失败");
    }
  };

  // 图谱节点跳回产出该版的那轮对话
  const jumpToMessage = (index: number) => {
    document.querySelector(`[data-mi="${index}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div ref={workbenchRef} className="flex h-full overflow-hidden">
      {/* ?scene= 参数叶子：独立 Suspense，挂起只影响这个空节点，编辑器主体照常渲染 */}
      <Suspense fallback={null}>
        <SceneSync
          onChange={(v) => {
            const next = sceneOf(v);
            setScene((cur) => (cur === next ? cur : next));
          }}
        />
      </Suspense>
      {/* 左区：历史会话（可拖宽，越过阈值吸附收起为窄条；宽度拖拽中由 DOM 直改，此处渲染值与 DOM 保持一致） */}
      <div
        ref={sessionsBoxRef}
        className="shrink-0 overflow-hidden transition-[width] duration-200 ease-out"
        style={{
          width: sessionsCollapsed
            ? SESSIONS_W.collapsed
            : dragRef.current?.mode === "sessions" && dragRef.current.lastW
              ? dragRef.current.lastW
              : sessionsWidth,
          transitionDuration:
            dragRef.current?.mode === "sessions"
              ? snapAnim === "collapse"
                ? "200ms"
                : snapAnim === "expand"
                  ? "150ms"
                  : "0ms"
              : undefined,
        }}
      >
        {sessionsCollapsed ? (
          <CollapsedRail onExpand={() => setSessionsCollapsed(false)} />
        ) : (
          <SessionsPanel
            docs={sceneDocs}
            savedId={savedId}
            commits={commits}
            headId={headId}
            sceneKey={sceneKey}
            onLoad={(d) => loadDoc(d)}
            onDelete={(id) => setConfirmDel(id)}
            onArchive={(id, archive) => void archiveDoc(id, archive)}
            onNew={newDoc}
            onOpenGraph={() => setGraphOpen(true)}
            onCollapse={() => setSessionsCollapsed(true)}
            onRename={(id, t) => void renameDoc(id, t)}
            onPin={(id, pin) => void pinDoc(id, pin)}
          />
        )}
      </div>
      <Sash active={resizing === "sessions"} onDown={startDrag("sessions")} />

      {/* 中区：对话流 + 指令输入（可拖宽，与右栏均衡）；顶栏 = 会话标题（正文操作在右栏顶部） */}
      <div
        ref={chatBoxRef}
        className="flex shrink-0 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-neutral-50 px-2 pb-2 pt-[11px] shadow-xs transition-[width] duration-200 ease-out"
        style={{
          width: dragRef.current?.mode === "chat" && dragRef.current.lastW ? dragRef.current.lastW : chatWidth,
          transitionDuration: dragRef.current?.mode === "chat" ? "0ms" : undefined,
        }}
      >
        <div className="flex min-w-0 shrink-0 items-center">
          {/* 只读标题：重命名走左侧历史会话的「…」菜单 */}
          <h1
            className="min-w-0 truncate px-2 text-[16px] font-semibold text-content-emphasis"
            title={displayTitle}
          >
            {displayTitle}
          </h1>
        </div>
        <ChatPanel
          messages={messages}
          streaming={streaming}
          streamPhase={streamPhase}
          liveThought={liveThought}
          liveThoughtSegs={liveThoughtSegs}
          liveExec={liveExec}
          liveText={liveText}
          parked={parked}
          pendingAction={pendingAction}
          canSend={canGenerate && !parked}
          files={materials}
          commits={commits ?? []}
          docTitle={displayTitle}
          scrollKey={savedId !== null ? `doc-${savedId}` : null}
          onSend={(text, atts, q) => void generate(text, atts, q)}
          onAnswerAsk={answerLegacyAsk}
          onResumeAsk={(answers) => {
            if (parked) void resumeAsk(parked, answers);
          }}
          onStop={stopStreaming}
          onEditMessage={editMessage}
          selections={selections}
          onRemoveSelection={removeSelection}
          onClearSelections={clearSelections}
        />
      </div>
      <Sash active={resizing === "chat"} onDown={startDrag("chat")} />

      {/* 右区：成稿区整体在 DocPane（操作行/富文本卡/事实锁/素材区）；参数行属场景簇，留在这里作插槽 */}
      <DocPane
        content={content}
        setContent={setContent}
        streaming={streaming}
        docEditing={docEditing}
        setDocEditing={setDocEditing}
        docDirty={docDirty}
        editBaseRef={editBaseRef}
        save={save}
        onDiscard={() => {
          if (savedId !== null) void clearDraft(`statement-doc-${savedId}`);
        }}
        title={title}
        sceneLabel={meta.label}
        isReply={sceneKey === "reply"}
        advisorId={advisorId}
        advisorName={advisor?.name}
        approved={approved}
        approveNum={(n) => setApproved((p) => [...p, n])}
        undoNum={(n) => setApproved((p) => p.filter((x) => x !== n))}
        factsText={`${fullFactsText}\n${toolFacts}`}
        useMaterials={useMaterials}
        experiences={experiences}
        awards={awards}
        expIds={expIds}
        setExpIds={setExpIds}
        awdIds={awdIds}
        setAwdIds={setAwdIds}
        threadMails={threadMails}
        params={
          <StatementParams
            sceneKey={sceneKey}
            curSchool={curSchool}
            curCollege={curCollege}
            schoolOptions={schoolOptions}
            collegeOptions={collegeOptions}
            advisorOptions={advisorOptions}
            advisorId={advisorId}
            pickSchool={pickSchool}
            pickCollege={pickCollege}
            pickAdvisor={pickAdvisor}
            targetId={targetId}
            setTargetId={setTargetId}
            targetOptions={targetOptions}
            intent={intent}
            setIntent={setIntent}
            focus={focus}
            setFocus={setFocus}
            duration={duration}
            setDuration={setDuration}
            language={language}
            setLanguage={setLanguage}
            role={role}
            setRole={setRole}
            interviewWords={interviewWords}
            replyNote={replyNote}
            setReplyNote={setReplyNote}
          />
        }
      />

      <VersionGraphDialog
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        commits={commits ?? []}
        headId={headId}
        messages={messages}
        onRestoreRequest={(c) => setConfirmRestore(c)}
      />

      <ConfirmDialog
        open={confirmDel !== null}
        title="删除这篇文书？"
        description="删除后不可恢复。"
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => {
          if (confirmDel !== null) void deleteDoc(confirmDel);
          setConfirmDel(null);
        }}
      />

      <ConfirmDialog
        open={confirmRestore !== null}
        title="恢复到这个版本？"
        description={
          confirmRestore
            ? `正文将回到${
                restoreTargetText(confirmRestore)
                  ? `「${restoreTargetText(confirmRestore)}」`
                  : "该版本"
              }（${confirmRestore.words} 字）。之后的版本不会丢失，仍保留在图谱中；对话记录不受影响。`
            : ""
        }
        confirmText="恢复"
        onCancel={() => setConfirmRestore(null)}
        onConfirm={() => {
          if (confirmRestore) void restoreCommit(confirmRestore);
          setConfirmRestore(null);
        }}
      />

      {/* 划选摘录浮条（监听/限额/渲染都在 useQuoteExcerpt） */}
      {quotePickBar}
    </div>
  );
}

/** ?scene= 参数叶子：useSearchParams 挂在独立 Suspense 里（与 nav-panel 的 OpenParamWatcher 同模式） */
function SceneSync({ onChange }: { onChange: (v: string) => void }) {
  const sp = useSearchParams();
  useEffect(() => onChange(sp.get("scene") ?? ""), [sp, onChange]);
  return null;
}

/** 三栏分隔条：仅作拖拽把手（视觉分隔由板块圆角与底色差承担，不再画竖线）；拖拽中显示蓝色反馈 */
function Sash({ active, onDown }: { active: boolean; onDown: (e: ReactPointerEvent<HTMLDivElement>) => void }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onPointerDown={onDown}
      className={cn("group relative w-3 shrink-0 cursor-col-resize", active && "bg-blue-50/70")}
    >
      {active ? <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-blue-500" /> : null}
    </div>
  );
}
