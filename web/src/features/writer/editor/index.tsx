"use client";

import { Tip } from "@/components/ui/tooltip";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "@/lib/toast";
import { putSetting } from "@/lib/synced-storage";
import { useSmoothText } from "@/lib/use-smooth-text";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PaneSash } from "@/components/ui/pane-sash";
import { CHAT_RATIO, SHARED_LAYOUT_KEY, usePaneLayout, SESSIONS_W } from "@/hooks/use-pane-layout";
import type { PaneLayoutSnapshot } from "@/lib/pane-layout-cookie";
import { useQuoteExcerpt } from "@/hooks/use-quote-excerpt";
import { contentParagraphs } from "@/features/writer/doc-diff";
import { ChatPanel } from "@/features/writer/panels/chat";
import { DocPane } from "@/features/writer/panels/doc-pane";
import { VersionGraphDialog } from "@/features/writer/panels/graph";
import { WriterParams } from "@/features/writer/panels/params";
import { CollapsedRail, sceneOf, SessionsPanel } from "@/features/writer/panels/sessions";
import { type DropdownOption } from "@/components/ui/dropdown";
import { canonDocDiffers } from "@/lib/doc-html";
import {
  AI_TOOL_LABELS,
  formatToolDetail,
  type ChatMsg,
  type ExecEntry,
  type ParkedState,
  type ThoughtSeg,
} from "@/lib/ai/agent/types";
import {
  INTERVIEW_DEFAULT_DURATION,
  INTERVIEW_DEFAULT_SPEED,
  INTERVIEW_DURATIONS,
  INTERVIEW_LANGS,
  clampInterviewSpeed,
  WRITER_SCENES,
  defaultTitle,
  factsBlock,
  threadBlock,
  interviewWordLimit,
  sceneMeta,
  type CommitRow,
  type DocRow,
  type MailPreview,
  type WriterAward,
  type WriterExp,
  type WriterProfile,
  type WriterSceneKey,
} from "@/lib/writer";
import type { MaterialFile } from "@/lib/materials";
import type { GateItemId, WriterGateItem } from "@/features/writer/panels/gate-card";
import { collegeLabel, schoolLabel } from "@/lib/advisors";
import { useSpectate } from "@/features/writer/editor/use-spectate";
import { useRun } from "@/features/writer/editor/use-run";
import { useDocSessions } from "@/features/writer/editor/use-docs";
import { type ComposerHandle, type SessionChip } from "@/components/chat/composer";
import { fileUrl, previewForFile, type Preview } from "@/components/preview/file-preview";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft-store";
import { fetchCommits, fetchDocs } from "@/lib/writer/client";

type Exp = WriterExp;
/** ask_user 运行快照的客户端宽松形状（服务端 AskSnapshot 的显示字段子集，Restore 用） */
type RunSnapshot = {
  scene?: string;
  thoughtSegs?: { text: string; ms?: number }[];
  frames?: { type?: string; phase?: string; name?: string; detail?: string; at?: string }[];
  pendingAsk?: { questions?: { question?: string; options?: string[]; multiSelect?: boolean }[] };
};
type Award = WriterAward;
type Target = { id: number; school: string };
export type TargetMajorRow = {
  id: number;
  targetId: number;
  school: string;
  college: string;
  majorName: string;
  majorCode: string;
  degreeType: string;
  direction: string;
};
type Advisor = { id: number; name: string; title: string; school: string; college: string; email: string };

export function WriterEditor({
  layout,
  experiences,
  awards,
  targets,
  targetMajors,
  advisors,
  mails,
  materials,
  profile,
}: {
  /** SSR 首帧直出用的布局 cookie 快照（page 读 cookie 传入） */
  layout?: PaneLayoutSnapshot;
  experiences: Exp[];
  awards: Award[];
  targets: Target[];
  targetMajors: TargetMajorRow[];
  advisors: Advisor[];
  mails: MailPreview[];
  materials: MaterialFile[];
  profile: WriterProfile;
}) {
  // 三栏宽度（拖拽 + 吸附收起 + 位置记忆）
  const {
    sessionsPx,
    sessionsCollapsed,
    setSessionsCollapsed,
    chatWidth,
    resizing,
    dragRef,
    workbenchRef,
    sessionsBoxRef,
    chatBoxRef,
    startDrag,
    layoutStable,
  } = usePaneLayout(SHARED_LAYOUT_KEY, CHAT_RATIO.default, 0, { initial: layout });

  // 拖拽 ref 只服务 DOM 实时预览：React 因收起阈值等状态重渲时，可能在 paint 前
  // 用状态宽覆盖手柄刚写的宽度。布局 effect 在 paint 前把实时值同步回去，渲染本身不读 ref。
  useLayoutEffect(() => {
    const drag = dragRef.current;
    if (!resizing || !drag) return;
    if (drag.mode === "sessions") {
      const sessionsEl = sessionsBoxRef.current;
      if (sessionsEl) {
        sessionsEl.style.width = `${drag.lastW}px`;
        sessionsEl.style.transitionDuration = "0ms";
      }
      if (drag.chatW != null) {
        const chatEl = chatBoxRef.current;
        if (chatEl) {
          chatEl.style.width = `${drag.chatW}px`;
          chatEl.style.transitionDuration = "0ms";
        }
      }
    } else {
      const chatEl = chatBoxRef.current;
      if (chatEl) {
        chatEl.style.width = `${drag.lastW}px`;
        chatEl.style.transitionDuration = "0ms";
      }
    }
  });

  // —— 场景与上下文（场景由栏2导航的 ?scene= 驱动；useSearchParams 下沉到 SceneSync 叶子，避免编辑器主体被 Suspense 包裹）——
  const [scene, setScene] = useState<WriterSceneKey>("taocixin");
  const [advisorId, setAdvisorId] = useState<number | null>(null);
  // 目标导师三级联动的显式选择（空 = 跟随已选导师）
  const [selSchool, setSelSchool] = useState("");
  const [selCollege, setSelCollege] = useState("");
  const [selMajorSchool, setSelMajorSchool] = useState("");
  const [selMajorCollege, setSelMajorCollege] = useState("");
  const [majorId, setMajorId] = useState<number | null>(null);
  const [targetId, setTargetId] = useState<number | null>(null);
  /** 回复场景勾选的往来信（null = 未显式设置，跟随默认勾最新一封收到的信）；按会话存 facts JSON */
  const [mailIds, setMailIds] = useState<number[] | null>(null);
  const [duration, setDuration] = useState<string>(INTERVIEW_DEFAULT_DURATION);
  const [language, setLanguage] = useState<string>(INTERVIEW_LANGS[0]);
  /** 面试语速（字/词每分钟）：按语言各存一份，讲稿设置卡可改；ls 跨会话沿用，facts 回显当次会话 */
  const [speed, setSpeed] = useState<Record<"中文" | "英文", number>>({ ...INTERVIEW_DEFAULT_SPEED });
  /** 推荐信推荐人四项：默认全空、逐框属于对话门禁（引导卡条目）；身份/职称/层次下拉可自定义；按会话存 facts JSON */
  const [role, setRole] = useState("");
  const [recommenderTitle, setRecommenderTitle] = useState("");
  const [recommender, setRecommender] = useState("");
  const [level, setLevel] = useState("");

  // —— 素材与参数 ——
  // —— 稿件 ——
  const [title, setTitle] = useState("");
  const [titleDirty, setTitleDirty] = useState(false);
  const [content, setContent] = useState("");
  const [streaming, setStreaming] = useState(false);
  // 成稿区流式平滑：打字机口径消费直播写入的 content；非流式（编辑/粘贴/终稿）直接透传无动画
  const smoothContent = useSmoothText(content, { enabled: streaming });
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
  /** 观战中的会话 id（ZCode「快照+订阅」同机制，轮询版）：本会话在其它窗口生成中时进入只读直播，
   *  快照灌进现有流式 state，观感与发起方一致；终态自动刷新服务端落库结果 */
  const [spectateId, setSpectateId] = useState<number | null>(null);
  // 右栏成稿区 Word 式编辑：默认只读，点编辑进入；有改动保存键才可用（对比进入编辑时的快照）。
  // 编辑态在编辑器持有：切换会话要存草稿（stashDraft 依赖它），成稿区只渲染交互。
  const [docEditing, setDocEditing] = useState(false);
  const [editBase, setEditBase] = useState("");
  // —— 文书清单 ——
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  // persistDraft 的即时镜像：流式回调与编辑重发都跑在发送那一刻的旧闭包里，读 state 会拿到旧值
  //（幽灵会话 = 首轮生成后按旧 savedId=null 又建一篇；幻影节点 = 重发回退后把旧正文当「编辑」落库）。
  // 会话 id 与其 HEAD commit 一律走 ref 读写，state 只管渲染
  const savedIdRef = useRef<number | null>(null);
  const headRef = useRef<{ docId: number; commitId: number | null } | null>(null);
  // —— 划选摘录（仿 ZCode）：监听、限额与浮条都在 hook 里，正文传进去算段落号 ——
  /** 摘录能对上当前稿的第几段（AI 以引用的段落号为位置锚点） */
  const matchPara = (text: string): number | null => {
    const paras = contentParagraphs(content);
    const probe = text.replace(/\s+/g, "").slice(0, 20);
    const idx = paras.findIndex((p) => p.replace(/\s+/g, "").includes(probe));
    return idx >= 0 ? idx + 1 : null;
  };
  const { selections, removeSelection, clearSelections, quotePickBar } = useQuoteExcerpt({ matchPara });
  // 换会话即换上下文 scope：划选引用清空（ZCode 同款）；有草稿则静默载入并回到编辑态。
  // 草稿不消费：留在草稿库，直到保存落库/显式丢弃/新一轮对话覆盖时才清——期间每次回来都能恢复
  useEffect(() => {
    clearSelections();
    let alive = true;
    const sid = savedId;
    // 挂起询问恢复：ask_user 暂停快照存服务端草稿库（跨刷新/重启存活），按帧序列重建执行记录
    void (async () => {
      const d = sid === null ? await Promise.resolve(null) : await loadDraft<RunSnapshot>(`statement-run-doc-${sid}`);
      if (!alive) return;
      const snap = d?.data;
      const qs = snap?.pendingAsk?.questions;
      if (sid === null || !snap?.pendingAsk || !qs?.length) {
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
            pend.out =
              f.phase === "error"
                ? `失败 · ${f.detail ?? "未知错误"}`
                : `${f.name === "write_doc" ? "写入" : "取回"} ${f.detail ?? 0} 字`;
            pend.tone = f.phase === "error" ? "fail" : "ok";
          }
        }
      }
      setParked({
        kind: "ask",
        runKey: `statement-run-doc-${sid}`,
        questions: (snap.pendingAsk.questions ?? []).map((x) => ({
          question: x.question ?? "",
          options: x.options ?? [],
          multiSelect: x.multiSelect === true,
        })),
        thoughtSegs: (snap.thoughtSegs ?? []).map((t) => ({ text: t.text, ms: t.ms })),
        exec,
      });
    })();
    (async () => {
      let draftContent: string | null = null;
      if (sid !== null) {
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
        setEditBase(doc.content);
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
  // 脏检查与块级 diff 同源（canonDocBlocks 规范块序列）：可见的都算——文字增删、段内/行尾空格、
  // 段落拆合、空行增删，以及格式差异（加粗/斜体/下划线/删除线、对齐、列表/引用/标题结构）；
  // 不可见的归一化痕迹不算——块间残留空白、div/p 等价、属性剥除、空段占位 br、b≡strong
  const docDirty = docEditing && canonDocDiffers(editBase, content);
  // 草稿写透：编辑态的改动防抖落草稿库——左侧导航是整页跳转，切走的钩子不会执行，
  // 只有随输入持续写透才能保证整页跳走也不丢。退出编辑态（无论保存/丢弃）即清草稿。
  useEffect(() => {
    if (savedId === null || !docEditing) return;
    const t = window.setTimeout(() => {
      if (docDirty) void saveDraft(`statement-doc-${savedId}`, { content });
      else void clearDraft(`statement-doc-${savedId}`);
    }, 400);
    return () => window.clearTimeout(t);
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
  /** 会话附件栏（跨轮可见的存留条目，随会话数据与 start 帧同步；× 强制摘除） */
  const [sessionChips, setSessionChips] = useState<SessionChip[]>([]);
  /** composer 实例（编辑重发回填该轮附件卡用） */
  const composerRef = useRef<ComposerHandle>(null);
  /** 事实锁已认可的数字（白名单） */
  const [approved, setApproved] = useState<string[]>([]);
  /** 本轮生成中工具取回内容的快照（事实锁已溯源基线之一，随 facts JSON 落库） */
  const [toolFacts, setToolFacts] = useState("");
  /** 勾选的经历/荣誉：限定 AI 写进正文的展示范围（投其所好）；事实锁基线不受此限。默认全不勾，由用户自己选 */
  const [expIds, setExpIds] = useState<number[]>([]);
  const [awdIds, setAwdIds] = useState<number[]>([]);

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
      [
        ...new Set(
          sortedAdvisors.filter((a) => schoolLabel(a.school) === curSchool).map((a) => collegeLabel(a.college)),
        ),
      ]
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
  const target = useMemo(() => targets.find((t) => t.id === targetId) ?? null, [targetId, targets]);
  const sceneDocs = useMemo(() => (docs ?? []).filter((d) => d.scene === scene), [docs, scene]);

  // 个人陈述/面试介绍的专业级联（学校 → 学院 → 专业）：数据源 = TargetMajor（院校板块按学院/专业挂的投递明细）
  const major = useMemo(() => targetMajors.find((m) => m.id === majorId) ?? null, [targetMajors, majorId]);
  const curMajorSchool = selMajorSchool || (major ? major.school : "");
  const curMajorCollege = curMajorSchool
    ? selMajorCollege || (major && major.school === curMajorSchool ? major.college : "")
    : "";
  const majorSchoolOptions = useMemo<DropdownOption[]>(
    () =>
      [...new Set(targetMajors.map((m) => m.school))]
        .sort((x, y) => x.localeCompare(y))
        .map((s) => ({ value: s, label: s })),
    [targetMajors],
  );
  const majorCollegeOptions = useMemo<DropdownOption[]>(
    () =>
      [...new Set(targetMajors.filter((m) => m.school === curMajorSchool).map((m) => m.college))]
        .filter(Boolean)
        .sort((x, y) => x.localeCompare(y))
        .map((c) => ({ value: c, label: c })),
    [targetMajors, curMajorSchool],
  );
  const majorOptions = useMemo<DropdownOption[]>(
    () =>
      targetMajors
        .filter((m) => m.school === curMajorSchool && (curMajorCollege ? m.college === curMajorCollege : true))
        .map((m) => ({
          value: String(m.id),
          label: [m.majorName || m.majorCode || "（未填专业）", m.degreeType, m.direction].filter(Boolean).join(" · "),
        })),
    [targetMajors, curMajorSchool, curMajorCollege],
  );

  // 专业级联选人：上级变化即作废下级已选（同校同院则保留）；选定专业后清显式选择，跟随专业回显。
  // 专业选定同时固定 targetId（生成门禁与目标上下文都用它）
  const pickMajorSchool = (v: string) => {
    setSelMajorSchool(v);
    setSelMajorCollege("");
    const keep = majorId !== null && major && major.school === v;
    if (!keep) {
      setMajorId(null);
      setTargetId(null);
    }
  };
  const pickMajorCollege = (v: string) => {
    setSelMajorCollege(v);
    const keep = majorId !== null && major && major.school === curMajorSchool && major.college === v;
    if (!keep) {
      // 专业作废时把当前学校补成显式选择：学校回显挂在已选专业上，否则会随专业一起被清空
      setSelMajorSchool(curMajorSchool);
      setMajorId(null);
      setTargetId(null);
    }
  };
  const pickMajor = (v: string) => {
    const m = targetMajors.find((x) => x.id === Number(v));
    setMajorId(Number(v));
    if (m) setTargetId(m.targetId);
    setSelMajorSchool("");
    setSelMajorCollege("");
  };

  // 三级联动选人：上级变化即作废下级已选（同校导师则保留）；选定导师后清显式选择，跟随导师回显
  const pickSchool = (v: string) => {
    setSelSchool(v);
    setSelCollege("");
    setAdvisorId((cur) => (cur !== null && advisor && schoolLabel(advisor.school) === v ? cur : null));
  };
  const pickCollege = (v: string) => {
    setSelCollege(v);
    const keep =
      advisorId !== null && advisor && schoolLabel(advisor.school) === curSchool && collegeLabel(advisor.college) === v;
    if (!keep) {
      // 导师作废时把当前学校补成显式选择：学校回显挂在已选导师上，否则会随导师一起被清空
      setSelSchool(curSchool);
      setAdvisorId(null);
    }
  };
  const pickAdvisor = (v: string) => {
    setAdvisorId(Number(v));
    setSelSchool("");
    setSelCollege("");
  };

  // 顶栏只读标题：无手改时跟随场景/目标自动生成
  const displayTitle =
    title ||
    defaultTitle(scene, {
      advisorName: advisor?.name,
      school: target?.school,
      majorName: major?.majorName || major?.majorCode || undefined,
      recommender: recommender || undefined,
    });

  // 回复场景的素材是往来邮件而非经历/荣誉：素材勾选与事实注入都对 reply 关闭
  const useMaterials = sceneKey !== "reply";
  // 个人陈述、面试介绍与推荐信共用「学校 → 学院 → 专业」目标级联（数据源 TargetMajor），选定专业固定 targetId
  const useMajorCascade = sceneKey === "ps" || sceneKey === "interview" || sceneKey === "recommend";

  // 回复场景：与所选导师的全部往来（新 → 旧），供勾选与事实锁基线
  const advisorMails = useMemo(
    () => mails.filter((m) => m.advisorId === advisorId).sort((a, b) => b.sentAt.localeCompare(a.sentAt)),
    [mails, advisorId],
  );
  // 有效勾选：未显式设置时默认勾最新一封收到的信（回复对象）；显式设置后按用户勾选（过滤已不存在的信）
  const effectiveMailIds = useMemo(() => {
    if (mailIds !== null) return mailIds.filter((id) => advisorMails.some((m) => m.id === id));
    const latestIn = advisorMails.find((m) => m.direction === "in");
    return latestIn ? [latestIn.id] : [];
  }, [mailIds, advisorMails]);
  const toggleMail = (id: number) => {
    setMailIds(effectiveMailIds.includes(id) ? effectiveMailIds.filter((x) => x !== id) : [...effectiveMailIds, id]);
  };

  // 面试篇幅：按时长与语速折算（时长/语言/语速在右栏讲稿设置卡设置）
  const interviewWords = useMemo(
    () => interviewWordLimit(duration, language, speed[language as "中文" | "英文"]),
    [duration, language, speed],
  );
  // 时长/语言的改动记忆（ls）：跨会话沿用用户上次的选择，默认值只兜底首次使用
  const pickDuration = (v: string) => {
    setDuration(v);
    putSetting("statement-interview-duration", v);
  };
  const pickLanguage = (v: string) => {
    setLanguage(v);
    putSetting("statement-interview-language", v);
  };
  // 语速同样按语言各写一份 ls；数值在输入框 blur 时钳制
  const pickSpeed = (lang: "中文" | "英文", v: number) => {
    const next = { ...speed, [lang]: v };
    setSpeed(next);
    putSetting("statement-interview-speed", JSON.stringify(next));
  };
  // 挂载时恢复上次使用的时长/语言/语速；已开会话的 facts 回显（loadDoc）优先级更高，只覆盖挂载这一次
  useEffect(() => {
    let alive = true;
    queueMicrotask(() => {
      if (!alive) return;
      const d = localStorage.getItem("statement-interview-duration");
      if (d && (INTERVIEW_DURATIONS as readonly string[]).includes(d)) setDuration(d);
      const l = localStorage.getItem("statement-interview-language");
      if (l && (INTERVIEW_LANGS as readonly string[]).includes(l)) setLanguage(l);
      const s = localStorage.getItem("statement-interview-speed");
      if (s) {
        try {
          const v = JSON.parse(s) as Record<string, unknown>;
          const zh = Number(v["中文"]);
          const en = Number(v["英文"]);
          setSpeed((p) => ({
            中文: Number.isFinite(zh) ? clampInterviewSpeed(zh) : p["中文"],
            英文: Number.isFinite(en) ? clampInterviewSpeed(en) : p["英文"],
          }));
        } catch {
          // ls 内容坏了就用默认语速
        }
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  // 事实源全量文本（档案全集 + 全部经历/荣誉）：事实锁只锚定真实性，不受勾选影响
  const fullFactsText = useMemo(() => factsBlock({ profile, experiences, awards }), [profile, experiences, awards]);
  // 事实锁基线的往来信部分：该导师全部往来（锁基线=全量不随勾选；勾选只决定注入给 AI 的展示范围）
  const threadFactsText = useMemo(
    () => (sceneKey === "reply" && advisor ? threadBlock(advisorMails, advisor.name) : ""),
    [sceneKey, advisor, advisorMails],
  );

  // 对话门禁（上半区域所有必填）：套磁/回复拦导师、ps/面试/推荐信拦目标专业；推荐信的身份/职称/姓名
  // 任一为空合并列一条「填写推荐人信息」，申请层次单列一条。非空时引导卡占输入框槽位，
  // 条目点击定位到参数卡对应区块
  const gateItems = useMemo<WriterGateItem[]>(
    () => [
      ...(meta.needAdvisor && advisorId === null ? [{ id: "advisor" as const, label: "选择导师" }] : []),
      ...(meta.needTarget && targetId === null ? [{ id: "major" as const, label: "选择目标院校与专业" }] : []),
      ...(sceneKey === "recommend" && (!role.trim() || !recommenderTitle.trim() || !recommender.trim())
        ? [{ id: "recommender" as const, label: "填写推荐人信息" }]
        : []),
      ...(sceneKey === "recommend" && !level.trim()
        ? [{ id: "recommender-level" as const, label: "选择申请层次" }]
        : []),
    ],
    [meta.needAdvisor, meta.needTarget, advisorId, targetId, sceneKey, role, recommenderTitle, recommender, level],
  );
  const canGenerate = !streaming && gateItems.length === 0;
  // 引导卡条目点击：参数卡对应区块滚动到位 + 边缘发光一拍。nonce 让同一目标连点也重启动画
  // （state 同值会被 React 跳过，发光覆盖层的 key 变化才会重挂）
  const [gateFlash, setGateFlash] = useState<{ id: GateItemId; nonce: number } | null>(null);
  const gateFlashTimer = useRef(0);
  const locateGateItem = (id: GateItemId) => {
    setGateFlash((p) => ({ id, nonce: (p?.nonce ?? 0) + 1 }));
    document.querySelector(`[data-gate="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    window.clearTimeout(gateFlashTimer.current);
    gateFlashTimer.current = window.setTimeout(() => setGateFlash(null), 2000);
  };

  /** 会话附件 chip 点击预览：库内件 HEAD 确认在盘后走材料库接口按扩展名分派；
   *  本地件原件不落库，预览提取正文快照（GET 附件正文，文本视图自己拉取） */
  const openSessionChip = async (chip: SessionChip): Promise<Preview | null> => {
    const ownerId = savedIdRef.current;
    if (!ownerId) return null;
    if (chip.sourceId != null) {
      const url = fileUrl(chip.sourceId);
      try {
        const res = await fetch(url, { method: "HEAD" });
        if (!res.ok) {
          toast.error("文件已丢失，无法预览");
          return null;
        }
      } catch {
        toast.error("无法访问文件");
        return null;
      }
      return previewForFile(chip.name, chip.ext, chip.sourceId);
    }
    // 本地件原件不落库：取正文快照（条目可能已被移出会话——取不到提示而不是白屏）
    const res = await fetch(`/api/ai/attachments?scope=writer&ownerId=${ownerId}&key=${encodeURIComponent(chip.key)}`);
    if (!res.ok) {
      toast.error("该附件已不在会话附件中，无法预览");
      return null;
    }
    const text = await res.text();
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return {
      kind: "text",
      id: 0,
      name: chip.name,
      ext: chip.ext || "txt",
      src: `data:text/plain;charset=utf-8;base64,${btoa(bin)}`,
    };
  };

  // 裸 URL 进入的场景恢复意图：SceneSync 挂载回调同步写入，落地后清除。挂载期（hydration 窗口）的
  // setScene 会被 React 整批吞掉（探针实证：restore 调了两次、零提交，120ms 后 docs 到达时 scene
  // 仍是旧值），「自动落最近会话」若信当帧 scene 就会在旧场景上抢跑——恢复必须走这份意图
  const pendingRestoreRef = useRef<WriterSceneKey | null>(null);

  // 场景位置记忆：切换即落盘。写入跳过挂载首跑——首跑时 scene 还是初始默认值，会抢先覆盖待恢复的记忆
  const sceneMemRef = useRef(false);
  useEffect(() => {
    if (!sceneMemRef.current) {
      sceneMemRef.current = true;
      return;
    }
    putSetting("statement-scene", scene);
  }, [scene]);

  // 场景切换：标题未手改时跟随默认
  useEffect(() => {
    let alive = true;
    queueMicrotask(() => {
      if (!alive || titleDirty) return;
      setTitle(
        defaultTitle(scene, {
          advisorName: advisor?.name,
          school: target?.school,
          majorName: major?.majorName || major?.majorCode || undefined,
          recommender: recommender || undefined,
        }),
      );
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, advisorId, targetId]);

  // 会话清单：失败静默会让「进入板块自动落会话」整链失效（docs 恒 null → 自动载入 effect
  // 永远早退，界面表现为空清单+空会话），所以失败要重试而不是吞掉
  const docsRef = useRef<DocRow[] | null>(docs);
  useEffect(() => {
    docsRef.current = docs;
  }, [docs]);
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
        // 快速连切时旧会话的响应可能晚到：不是当前会话就丢弃，防止图谱/HEAD 被串会话覆盖
        if (savedIdRef.current !== docId) return;
        setCommits(list);
        setHeadId(head);
        headRef.current = { docId, commitId: head };
      })
      .catch(() => {});
  };

  // —— 采纳服务端创建/落库的会话 id（ZCode：宿主拥有持久化，客户端只管界面）——
  //     新会话首轮：服务端在生成请求入口建行，done/parked 帧回传 id 后据此对齐本地状态
  const adoptDoc = (id: number) => {
    savedIdRef.current = id;
    // 新会话：HEAD 归零（init commit 由 loadCommits 回填）；续写则 HEAD 未变，ref 保持
    if (headRef.current?.docId !== id) headRef.current = { docId: id, commitId: null };
    setSavedId(id);
    rememberDoc(scene, id);
    void loadDocs();
    void loadCommits(id);
  };

  // —— 流式运行引擎：编辑重发 / onTool 记录 / 一轮流式骨架 / generate / resumeAsk / 停止（实现在 editor/use-run）——
  const { generate, resumeAsk, stopStreaming, editLastAndRerun } = useRun({
    savedIdRef,
    abortRef,
    headRef,
    savedId,
    streaming,
    parked,
    canGenerate,
    content,
    messages,
    commits,
    scene,
    sceneKey,
    meta,
    advisor,
    target,
    major,
    advisorId,
    targetId,
    majorId,
    duration,
    language,
    role,
    recommender,
    recommenderTitle,
    level,
    title,
    expIds,
    awdIds,
    useMaterials,
    useMajorCascade,
    approved,
    toolFacts,
    effectiveMailIds,
    interviewWords,
    adoptDoc,
    loadDocs,
    loadCommits,
    setStreaming,
    setPendingAction,
    setApproved,
    setMessages,
    setParked,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    setContent,
    setToolFacts,
    setSpectateId,
    setSessionChips,
    composerRef,
  });

  // —— 跨窗口直播（观战）：触发轮询 / SSE 订阅 / 退出复位（机制实现在 editor/use-spectate）——
  useSpectate({
    savedIdRef,
    abortRef,
    loadCommits,
    spectateId,
    savedId,
    streaming,
    setStreaming,
    setPendingAction,
    setSpectateId,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    setMessages,
    setDocs,
    setContent,
    setToolFacts,
  });
  /** 记住当前打开的会话（按场景）：刷新后优先回到它，而不是无脑落「最近一条」 */
  const rememberDoc = (docScene: string, id: number) => {
    putSetting(`statement-doc-${docScene}`, String(id));
  };
  // —— 会话存取与落库：保存 / 草稿 / 载入 / 删除 / 存档 / 重命名 / 置顶 / 新建 / 恢复（实现在 editor/use-docs）——
  const {
    save,
    loadDoc,
    deleteDoc,
    archiveDoc,
    renameDoc,
    pinDoc,
    newDoc,
    restoreTargetText,
    restoreCommit,
  } = useDocSessions({
    savedIdRef,
    headRef,
    pendingRestoreRef,
    savedId,
    scene,
    sceneKey,
    meta,
    advisor,
    target,
    major,
    advisorId,
    targetId,
    majorId,
    title,
    content,
    messages,
    commits,
    headId,
    docs,
    docEditing,
    docDirty,
    speed,
    duration,
    language,
    role,
    recommenderTitle,
    recommender,
    level,
    expIds,
    awdIds,
    approved,
    toolFacts,
    effectiveMailIds,
    useMaterials,
    useMajorCascade,
    spectateId,
    rememberDoc,
    loadDocs,
    loadCommits,
    setScene,
    setAdvisorId,
    setTargetId,
    setTitle,
    setTitleDirty,
    setContent,
    setSavedId,
    setMessages,
    setExpIds,
    setAwdIds,
    setMailIds,
    setMajorId,
    setSelSchool,
    setSelCollege,
    setSelMajorSchool,
    setSelMajorCollege,
    setApproved,
    setToolFacts,
    setDuration,
    setLanguage,
    setSpeed,
    setRole,
    setRecommenderTitle,
    setRecommender,
    setLevel,
    setCommits,
    setHeadId,
    setSessionChips,
  });

  return (
    <div ref={workbenchRef} className="flex h-full overflow-hidden">
      {/* ?scene= 参数叶子：独立 Suspense，挂起只影响这个空节点，编辑器主体照常渲染 */}
      <Suspense fallback={null}>
        <SceneSync
          onChange={(v, initial) => {
            // 裸 URL（或无效场景）在挂载时同步恢复位置记忆；不等 URL replace 生效，
            // 避免与「自动落最近会话」赛跑。空参的后续导航仍不回退默认场景。
            if (initial && !WRITER_SCENES.some((s) => s.key === v)) {
              const last = localStorage.getItem("statement-scene");
              if (last && WRITER_SCENES.some((s) => s.key === last) && last !== "taocixin") {
                pendingRestoreRef.current = last as WriterSceneKey;
                setScene(last as WriterSceneKey);
                window.history.replaceState(null, "", `/statement?scene=${last}`);
              }
              return;
            }
            if (!v) return;
            const next = sceneOf(v);
            // 恢复意图已从 URL 落地（或被别的 replace 覆盖）→ 与 URL 对齐即清除
            if (pendingRestoreRef.current === next) pendingRestoreRef.current = null;
            setScene((cur) => (cur === next ? cur : next));
          }}
        />
      </Suspense>
      {/* 左区：历史会话（可拖宽，越过阈值吸附收起为窄条；宽度拖拽中由 DOM 直改，此处渲染值与 DOM 保持一致） */}
      <div
        ref={sessionsBoxRef}
        className="shrink-0 overflow-hidden transition-[width] duration-200 ease-out"
        style={{
          width: sessionsCollapsed ? SESSIONS_W.collapsed : sessionsPx,
          transitionDuration: resizing === "sessions" || !layoutStable ? "0ms" : undefined,
        }}
      >
        {sessionsCollapsed ? (
          <CollapsedRail onExpand={() => setSessionsCollapsed(false)} />
        ) : (
          <SessionsPanel
            docs={sceneDocs}
            savedId={savedId}
            commits={commits}
            sceneKey={sceneKey}
            onLoad={(d) => loadDoc(d)}
            onDelete={(id) => setConfirmDel(id)}
            onArchive={(id) => void archiveDoc(id)}
            onNew={newDoc}
            onOpenGraph={() => setGraphOpen(true)}
            onCollapse={() => setSessionsCollapsed(true)}
            onRename={(id, t) => void renameDoc(id, t)}
            onPin={(id, pin) => void pinDoc(id, pin)}
          />
        )}
      </div>
      {/* 左栏非卡、中栏是卡：接缝无缝，蓝线贴中栏左边框 */}
      <PaneSash active={resizing === "sessions"} onDown={startDrag("sessions")} line="end" />

      {/* 中区：对话流 + 指令输入（可拖宽，与右栏均衡）；顶栏 = 会话标题（正文操作在右栏顶部） */}
      <div
        ref={chatBoxRef}
        className="flex shrink-0 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-neutral-50 px-2 pb-2 pt-[11px] shadow-xs transition-[width] duration-200 ease-out"
        style={{
          width: chatWidth,
          transitionDuration: resizing === "chat" || !layoutStable ? "0ms" : undefined,
        }}
      >
        <div className="flex min-w-0 shrink-0 items-center">
          {/* 只读标题：重命名走左侧历史会话的「…」菜单 */}
          <Tip label={displayTitle}>
            <h1 className="min-w-0 truncate px-2 text-[16px] font-semibold text-content-emphasis">{displayTitle}</h1>
          </Tip>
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
          gateItems={spectateId !== null ? [] : gateItems}
          onGateItem={locateGateItem}
          gateKey={spectateId !== null ? undefined : `${sceneKey}:${savedId}`}
          files={materials}
          commits={commits ?? []}
          docTitle={displayTitle}
          scrollKey={savedId !== null ? `doc-${savedId}` : null}
          onSend={(text, atts, q, imgs) => void generate(text, atts, q, imgs)}
          onResumeAsk={(answers) => {
            if (parked) void resumeAsk(parked, answers);
          }}
          onStop={stopStreaming}
          onEditRerun={editLastAndRerun}
          selections={selections}
          onRemoveSelection={removeSelection}
          onClearSelections={clearSelections}
          sessionChips={sessionChips}
          onOpenSessionChip={openSessionChip}
          onRemoveSessionChip={(key) => {
            const ownerId = savedIdRef.current;
            if (!ownerId) return;
            void fetch("/api/ai/attachments", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ scope: "writer", ownerId, key }),
            })
              .then((r) => r.json() as Promise<{ ok?: boolean; removedName?: string; attachments?: SessionChip[] }>)
              .then((j) => {
                if (!j.ok) throw new Error("移除失败");
                if (j.attachments) setSessionChips(j.attachments);
                if (j.removedName) toast.success(`已移出本会话附件：「${j.removedName}」`);
              })
              .catch((e) => toast.error(e instanceof Error ? e.message : "移除失败"));
          }}
          composerRef={composerRef}
        />
      </div>
      <PaneSash active={resizing === "chat"} onDown={startDrag("chat")} />

      {/* 右区：成稿区整体在 DocPane（操作行/富文本卡/事实锁/素材区）；参数行属场景簇，留在这里作插槽 */}
      <DocPane
        content={smoothContent}
        setContent={setContent}
        streaming={streaming}
        docEditing={docEditing}
        setDocEditing={setDocEditing}
        docDirty={docDirty}
        editBase={editBase}
        setEditBase={setEditBase}
        save={save}
        onDiscard={() => {
          if (savedId !== null) void clearDraft(`statement-doc-${savedId}`);
        }}
        title={title}
        sceneLabel={meta.label}
        isReply={sceneKey === "reply"}
        isInterview={sceneKey === "interview"}
        duration={duration}
        pickDuration={pickDuration}
        language={language}
        pickLanguage={pickLanguage}
        speed={speed[language as "中文" | "英文"]}
        pickSpeed={pickSpeed}
        advisorId={advisorId}
        advisorName={advisor?.name}
        approved={approved}
        approveNum={(n) => setApproved((p) => [...p, n])}
        undoNum={(n) => setApproved((p) => p.filter((x) => x !== n))}
        factsText={`${fullFactsText}\n${toolFacts}\n${threadFactsText}`}
        useMaterials={useMaterials}
        experiences={experiences}
        awards={awards}
        expIds={expIds}
        setExpIds={setExpIds}
        awdIds={awdIds}
        setAwdIds={setAwdIds}
        mails={advisorMails}
        mailIds={effectiveMailIds}
        onToggleMail={toggleMail}
        params={
          <WriterParams
            sceneKey={sceneKey}
            flash={gateFlash}
            curSchool={curSchool}
            curCollege={curCollege}
            schoolOptions={schoolOptions}
            collegeOptions={collegeOptions}
            advisorOptions={advisorOptions}
            advisorId={advisorId}
            pickSchool={pickSchool}
            pickCollege={pickCollege}
            pickAdvisor={pickAdvisor}
            targetMajors={targetMajors}
            curMajorSchool={curMajorSchool}
            curMajorCollege={curMajorCollege}
            majorSchoolOptions={majorSchoolOptions}
            majorCollegeOptions={majorCollegeOptions}
            majorOptions={majorOptions}
            majorId={majorId}
            pickMajorSchool={pickMajorSchool}
            pickMajorCollege={pickMajorCollege}
            pickMajor={pickMajor}
            role={role}
            setRole={setRole}
            recommenderTitle={recommenderTitle}
            setRecommenderTitle={setRecommenderTitle}
            recommender={recommender}
            setRecommender={setRecommender}
            level={level}
            setLevel={setLevel}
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
                restoreTargetText(confirmRestore) ? `「${restoreTargetText(confirmRestore)}」` : "该版本"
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

/** ?scene= 参数叶子：useSearchParams 挂在独立 Suspense 里（与 nav/panel 的 OpenParamWatcher 同模式） */
function SceneSync({ onChange }: { onChange: (v: string, initial: boolean) => void }) {
  const sp = useSearchParams();
  const scene = sp.get("scene") ?? "";
  const mountedRef = useRef(false);
  useEffect(() => {
    // 会话载入会重渲编辑器，但不能用上一帧 URL 反向覆盖刚选中的场景。
    if (scene !== (new URLSearchParams(window.location.search).get("scene") ?? "")) return;
    const initial = !mountedRef.current;
    mountedRef.current = true;
    onChange(scene, initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);
  return null;
}
