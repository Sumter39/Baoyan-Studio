"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { usePaneLayout, SESSIONS_W } from "@/features/writer/use-pane-layout";
import { useQuoteExcerpt } from "@/features/writer/use-quote-excerpt";
import { ChatPanel } from "@/features/writer/statement-chat";
import { DocPane } from "@/features/writer/statement-doc-pane";
import { VersionGraphDialog } from "@/features/writer/statement-graph";
import { StatementParams } from "@/features/writer/statement-params";
import { CollapsedRail, sceneOf, SessionsPanel } from "@/features/writer/statement-sessions";
import { type DropdownOption } from "@/components/ui/dropdown";
import { canonDocBlocks, canonDocDiffers, diffDocBlocks, docPlain } from "@/lib/doc-html";
import {
  INTERVIEW_DEFAULT_DURATION,
  INTERVIEW_DEFAULT_SPEED,
  INTERVIEW_DURATIONS,
  INTERVIEW_LANGS,
  clampInterviewSpeed,
  STATEMENT_SCENES,
  ACTION_LABEL,
  defaultTitle,
  factsBlock,
  threadBlock,
  AI_TOOL_LABELS,
  extractStreamingDoc,
  execFromFrames,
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
import type { GateItemId, StatementGateItem } from "@/features/writer/statement-gate-card";
import { collegeLabel, schoolLabel } from "@/lib/advisors";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft-store";
import { streamStatement, type StreamEnd, type ToolEvent } from "@/features/writer/statement-stream";
import {
  deleteDoc as deleteDocRequest,
  docAction,
  fetchCommits,
  fetchDocs,
  restoreDoc,
  rewindDoc,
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

export function StatementEditor({
  experiences,
  awards,
  targets,
  targetMajors,
  advisors,
  mails,
  materials,
  profile,
}: {
  experiences: Exp[];
  awards: Award[];
  targets: Target[];
  targetMajors: TargetMajorRow[];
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
  // persistDraft 的即时镜像：流式回调与编辑重发都跑在发送那一刻的旧闭包里，读 state 会拿到旧值
  //（幽灵会话 = 首轮生成后按旧 savedId=null 又建一篇；幻影节点 = 重发回退后把旧正文当「编辑」落库）。
  // 会话 id 与其 HEAD commit 一律走 ref 读写，state 只管渲染
  const savedIdRef = useRef<number | null>(null);
  const headRef = useRef<{ docId: number; commitId: number | null } | null>(null);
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
              pend.out = f.phase === "error" ? `失败 · ${f.detail ?? "未知错误"}` : `${f.name === "write_doc" ? "写入" : "取回"} ${f.detail ?? 0} 字`;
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
  const displayTitle = title || defaultTitle(scene, {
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
    setMailIds(
      effectiveMailIds.includes(id) ? effectiveMailIds.filter((x) => x !== id) : [...effectiveMailIds, id],
    );
  };

  // 面试篇幅：按时长与语速折算（时长/语言/语速在右栏讲稿设置卡设置）
  const interviewWords = useMemo(
    () => interviewWordLimit(duration, language, speed[language as "中文" | "英文"]),
    [duration, language, speed],
  );
  // 时长/语言的改动记忆（ls）：跨会话沿用用户上次的选择，默认值只兜底首次使用
  const pickDuration = (v: string) => {
    setDuration(v);
    localStorage.setItem("statement-interview-duration", v);
  };
  const pickLanguage = (v: string) => {
    setLanguage(v);
    localStorage.setItem("statement-interview-language", v);
  };
  // 语速同样按语言各写一份 ls；数值在输入框 blur 时钳制
  const pickSpeed = (lang: "中文" | "英文", v: number) => {
    const next = { ...speed, [lang]: v };
    setSpeed(next);
    localStorage.setItem("statement-interview-speed", JSON.stringify(next));
  };
  // 挂载时恢复上次使用的时长/语言/语速；已开会话的 facts 回显（loadDoc）优先级更高，只覆盖挂载这一次
  useEffect(() => {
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
  }, []);

  // 事实源全量文本（档案全集 + 全部经历/荣誉）：事实锁只锚定真实性，不受勾选影响
  const fullFactsText = useMemo(
    () => factsBlock({ profile, experiences, awards }),
    [profile, experiences, awards],
  );
  // 事实锁基线的往来信部分：该导师全部往来（锁基线=全量不随勾选；勾选只决定注入给 AI 的展示范围）
  const threadFactsText = useMemo(
    () => (sceneKey === "reply" && advisor ? threadBlock(advisorMails, advisor.name) : ""),
    [sceneKey, advisor, advisorMails],
  );

  // 对话门禁（上半区域所有必填）：套磁/回复拦导师、ps/面试/推荐信拦目标专业；推荐信的身份/职称/姓名
  // 任一为空合并列一条「填写推荐人信息」，申请层次单列一条。非空时引导卡占输入框槽位，
  // 条目点击定位到参数卡对应区块
  const gateItems = useMemo<StatementGateItem[]>(
    () => [
      ...(meta.needAdvisor && advisorId === null ? [{ id: "advisor" as const, label: "选择导师" }] : []),
      ...(meta.needTarget && targetId === null ? [{ id: "major" as const, label: "选择目标院校与专业" }] : []),
      ...(sceneKey === "recommend" && (!role.trim() || !recommenderTitle.trim() || !recommender.trim())
        ? [{ id: "recommender" as const, label: "填写推荐人信息" }]
        : []),
      ...(sceneKey === "recommend" && !level.trim() ? [{ id: "recommender-level" as const, label: "选择申请层次" }] : []),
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

  // 裸 URL 进入的场景恢复意图：restore effect 同步写入，落地后清除。挂载期（hydration 窗口）的
  // setScene 会被 React 整批吞掉（探针实证：restore 调了两次、零提交，120ms 后 docs 到达时 scene
  // 仍是旧值），「自动落最近会话」若信当帧 scene 就会在旧场景上抢跑——恢复必须走这份意图
  const pendingRestoreRef = useRef<StatementSceneKey | null>(null);

  // 栏2导航改 ?scene= 时跟随切换（SceneSync 叶子负责读取参数，编辑器主体不被 Suspense 包裹）。
  // 不带参数进入时**同步**恢复上次所在场景：若等 URL replace 生效再切，会和「自动落会话」赛跑
  // （落会话在旧场景上先载套磁信会话并 replace 回去，谁后到谁说了算，表现就是切走再回来总回套磁信）
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("scene");
    if (raw && STATEMENT_SCENES.some((s) => s.key === raw)) return;
    const last = localStorage.getItem("statement-scene");
    if (last && STATEMENT_SCENES.some((s) => s.key === last) && last !== "taocixin") {
      pendingRestoreRef.current = last as StatementSceneKey;
      setScene(last as StatementSceneKey);
      router.replace(`/statement?scene=${last}`);
    }
  }, []);

  // 场景位置记忆：切换即落盘。写入跳过挂载首跑——首跑时 scene 还是初始默认值，会抢先覆盖待恢复的记忆
  const sceneMemRef = useRef(false);
  useEffect(() => {
    if (!sceneMemRef.current) {
      sceneMemRef.current = true;
      return;
    }
    localStorage.setItem("statement-scene", scene);
  }, [scene]);

  // 场景切换：标题未手改时跟随默认
  useEffect(() => {
    if (!titleDirty)
      setTitle(defaultTitle(scene, {
        advisorName: advisor?.name,
        school: target?.school,
        majorName: major?.majorName || major?.majorCode || undefined,
        recommender: recommender || undefined,
      }));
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

  // —— ZCode 式编辑重发（只允许最后一条用户消息）：保存 = 剔除该轮（其回复与后续事件行一并移除），
  //     正文回退到该轮之前（HEAD 静默回退、不记节点），再以编辑后的文本重新发起生成。
  //     generate 显式接收剔除后的对话与回退后的正文——读旧闭包 state 会把已剔除的轮次带上 ——
  const editLastAndRerun = async (idx: number, text: string) => {
    if (streaming || parked || !text.trim()) return;
    const afterIdx = idx + 1;
    const afterMsg = messages[afterIdx];
    let rewindTo: number | null = null;
    let preContent = content;
    if (afterMsg?.role === "assistant") {
      const node = (commits ?? []).find((c) => c.messageIndex === afterIdx);
      if (node) {
        preContent = node.parentId != null ? ((commits ?? []).find((c) => c.id === node.parentId)?.content ?? "") : "";
        rewindTo = node.parentId;
      } else {
        // 本轮没有产出节点（ask_user 作答后未生成、流被掐断）：没有版本可回退，HEAD 原地不动。
        // 置空会把整条历史作废成孤儿
        rewindTo = headRef.current?.commitId ?? null;
      }
    } else {
      rewindTo = headRef.current?.commitId ?? null;
    }
    const kept = messages.slice(0, idx);
    setMessages(kept);
    setContent(preContent);
    if (savedId !== null) {
      const res = await rewindDoc(savedId, rewindTo, preContent, kept);
      if (res?.ok) {
        // HEAD 静默回退后先同步 ref 再开生成：generate 的预落库读 ref，等 loadCommits 回来会晚一步
        headRef.current = { docId: savedId, commitId: rewindTo };
        void loadCommits(savedId);
      }
    }
    void generate(text, [], null, { messages: kept, content: preContent });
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
        pending.out = ev.phase === "error" ? `失败 · ${ev.detail ?? "未知错误"}` : `${ev.name === "write_doc" ? "写入" : "取回"} ${ev.detail ?? 0} 字`;
        pending.tone = ev.phase === "error" ? "fail" : "ok";
      }
    }
    setLiveExec([...execLocal]);
  };

  /** 终止本轮生成：唯一通道是服务端 runs 端点（连接断开不停止生成，ZCode 语义）；
   *  本地 abort 只负责立刻掐断界面流，服务端随后按中止收尾落库（观战轮询/刷新可见） */
  const stopStreaming = () => {
    const id = savedIdRef.current;
    if (id) void fetch(`/api/statement/runs?docId=${id}&action=stop`, { method: "POST" }).catch(() => {});
    abortRef.current?.abort();
  };

  // —— 跨窗口直播（观战）——
  /** 触发：本会话出现在服务端活跃运行清单（且不是本窗口自己在生成）→ 进入观战态 */
  useEffect(() => {
    if (spectateId !== null || streaming) return;
    const t = window.setInterval(() => {
      const id = savedIdRef.current;
      if (!id || abortRef.current) return;
      fetch("/api/statement/runs")
        .then((r) => r.json())
        .then((j: { runs?: { docId: number; phase: string }[] }) => {
          if ((j.runs ?? []).some((x) => x.docId === id && x.phase === "running")) {
            // streaming 置 true：live 块（思考/执行记录/正文流）只在流式态渲染，观感与发起方一致
            setStreaming(true);
            setPendingAction("对话");
            setSpectateId(id);
          }
        })
        .catch(() => {});
    }, 2500);
    return () => window.clearInterval(t);
  }, [spectateId, streaming]);

  /** 退出观战并回到服务端落库后的正常模式（终态/parked/条目消失共用） */
  const exitSpectate = (id: number) => {
    setSpectateId(null);
    setStreaming(false);
    setPendingAction("");
    setStreamPhase(null);
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
    void (async () => {
      try {
        const list = await fetchDocs();
        setDocs(list);
        const d = list.find((x) => x.id === id);
        if (!d) return;
        const msgs = JSON.parse(d.messages || "[]");
        setMessages(
          Array.isArray(msgs)
            ? msgs.filter((m: ChatMsg) => m && (m.role === "user" || m.role === "assistant" || m.role === "system") && typeof m.content === "string")
            : [],
        );
        setContent(d.content);
        const f = JSON.parse(d.facts || "{}");
        setToolFacts(typeof f.toolFacts === "string" ? f.toolFacts : "");
        void loadCommits(id);
      } catch {}
    })();
  };

  /** 观战直播（仿 ZCode session/subscribe）：SSE 订阅生成帧——先收 catchup（当前累积进度），
   *  再逐字接续与发起方相同的帧流；终态/parked/gone 即退出观战并拉落库结果 */
  useEffect(() => {
    if (spectateId === null) return;
    // 进入观战：复位残留的上一轮 live 状态，从 catchup 当前进度开始
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
    setStreamPhase(null);
    setPendingAction("对话");
    let docRaw = "";
    let alive = true;
    const finish = () => {
      if (!alive) return;
      alive = false;
      es.close();
      exitSpectate(spectateId);
    };
    const es = new EventSource(`/api/statement/runs/stream?docId=${spectateId}`);
    es.onmessage = (ev) => {
      if (!alive) return;
      let f: {
        type?: string;
        phase?: string;
        name?: string;
        detail?: string;
        thought?: string;
        carriedSegs?: ThoughtSeg[];
        text?: string;
        frames?: { phase: "call" | "result" | "error"; name: string; detail?: string; at?: string }[];
        doc?: string | null;
        delta?: string;
        content?: string;
        pendingUser?: { content: string; at: string };
        stopped?: boolean;
      };
      try {
        f = JSON.parse(ev.data);
      } catch {
        return;
      }
      switch (f.type) {
        case "catchup": {
          if (f.phase !== "running") {
            finish();
            return;
          }
          const pu = f.pendingUser;
          if (pu?.content) {
            setMessages((cur) => {
              const last = cur[cur.length - 1];
              if (last?.role === "user" && last.content === pu.content) return cur;
              return [...cur, { role: "user", at: pu.at, content: pu.content }];
            });
          }
          setLiveThoughtSegs(f.carriedSegs ?? []);
          setLiveThought(f.thought ?? "");
          setLiveText(f.text ?? "");
          setLiveExec(execFromFrames(f.frames ?? []));
          setStreamPhase(f.text ? "writing" : f.thought ? "thinking" : null);
          docRaw = "";
          if (f.doc) setContent(f.doc);
          break;
        }
        case "reasoning": {
          setStreamPhase((p) => p ?? "thinking");
          setLiveThought((t) => t + (f.delta ?? ""));
          break;
        }
        case "text": {
          setStreamPhase("writing");
          setLiveText((t) => t + (f.delta ?? ""));
          break;
        }
        case "tool": {
          // 与发起方 makeOnTool 同构：call 入列、result/error 回填最近同工具未决条目
          if (!f.name || (f.phase !== "call" && f.phase !== "result" && f.phase !== "error")) break;
          const frame = { phase: f.phase, name: f.name, detail: f.detail, at: new Date().toISOString() };
          setLiveExec((cur) => {
            const next = [...cur];
            const label = AI_TOOL_LABELS[f.name!] ?? f.name!;
            if (f.name === "ask_user" && f.phase === "call") {
              let q = f.detail ?? "";
              try {
                const j = JSON.parse(f.detail ?? "") as { questions?: { question?: string }[] };
                if (j.questions?.length) q = `${j.questions.length} 题：${j.questions.map((x) => x.question).join(" / ")}`;
              } catch {}
              next.push({ kind: "ask", label, detail: q.length > 80 ? `${q.slice(0, 80)}…` : q, at: frame.at });
            } else if (f.phase === "call") {
              next.push({ kind: "tool", label, detail: formatToolDetail(f.detail), at: frame.at });
            } else {
              const pending = [...next].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
              if (pending) {
                pending.out = f.phase === "error" ? `失败 · ${f.detail ?? "未知错误"}` : `${f.name === "write_doc" ? "写入" : "取回"} ${f.detail ?? 0} 字`;
                pending.tone = f.phase === "error" ? "fail" : "ok";
              }
            }
            return next;
          });
          break;
        }
        case "doc": {
          docRaw = "";
          setContent(f.content ?? "");
          break;
        }
        case "doc-delta": {
          docRaw += f.delta ?? "";
          setContent(extractStreamingDoc(docRaw));
          break;
        }
        case "parked": {
          finish();
          break;
        }
        case "done": {
          finish();
          break;
        }
        case "gone": {
          finish();
          break;
        }
      }
    };
    // 断线由 EventSource 自动重连，重连后服务端会重发 catchup 对齐进度
    return () => {
      alive = false;
      es.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spectateId]);

  /** 观战中切走会话（自动落会话/手动载入）：静默退出观战态，不打扰目标会话 */
  useEffect(() => {
    if (spectateId !== null && savedId !== spectateId) {
      setSpectateId(null);
      setStreaming(false);
      setPendingAction("");
      setStreamPhase(null);
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      setLiveExec([]);
    }
  }, [savedId, spectateId]);

  // —— 流式一轮的公共骨架（generate 新指令 / resumeAsk 问答续跑共用）：handler 构造与
  //     parked / 主动终止 / 正常完成三种收尾都在这里，两端只准备各自的请求体与前后缀 ——
  /** 一轮流式过程中的可变量（handler 闭包读写，收尾时取终值） */
  type StreamRound = {
    thought: string;
    thoughtStart: number | null;
    thoughtMs: number | null;
    chatText: string;
    docRaw: string;
    docContent: string | null;
    factsExtra: string;
    /** 服务端落库后的会话 id（新会话首轮由 done/parked 帧回传） */
    docId?: number;
    /** 显式停止（服务端已按中止收尾落库，本地补「对话已中止」事件行） */
    stopped?: boolean;
  };
  const newRound = (): StreamRound => ({
    thought: "",
    thoughtStart: null,
    thoughtMs: null,
    chatText: "",
    docRaw: "",
    docContent: null,
    factsExtra: "",
  });
  /** 本轮思考的分段终值 = 既有前缀 + 本轮一段（秒表口径对齐 ZCode：墙钟、秒级向上取整、最少 1s） */
  const roundSegs = (r: StreamRound, prefix: ThoughtSeg[]): ThoughtSeg[] =>
    r.thought.trim()
      ? [
          ...prefix,
          {
            text: r.thought,
            ms: Math.max(1000, r.thoughtMs ?? (r.thoughtStart !== null ? Date.now() - r.thoughtStart : 0)),
          },
        ]
      : prefix;
  /** 流式结束后的界面复位（成功/失败/终止共用） */
  const resetStreamUi = () => {
    abortRef.current = null;
    setStreaming(false);
    setPendingAction("");
    setStreamPhase(null);
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
  };

  /** 跑一轮流式并按结束方式收尾：parked 只挂起（收尾交给续跑），终止与正常完成都落库 */
  const runStream = async (
    body: Parameters<typeof streamStatement>[0],
    r: StreamRound,
    execLocal: ExecEntry[],
    opts: {
      /** 续跑时既有的思考分段（新指令轮 = 空前缀） */
      segsPrefix: ThoughtSeg[];
      /** 本轮开始时的正文：落库正文与 parked 回填的兜底 */
      prevContent: string;
      /** 工具快照基线（本轮开始前的 toolFacts） */
      toolFactsBase: string;
      /** parked 先落库与收尾 setMessages 用的对话前缀 */
      messages: ChatMsg[];
    },
  ): Promise<StreamEnd> => {
    const ac = new AbortController();
    abortRef.current = ac;
    const end = await streamStatement(
      body,
      {
        // 起手帧：立刻采纳服务端建好的会话 id（新会话首轮的终止/观战从此有正确目标）
        onStart: (docId) => {
          r.docId = docId;
          if (docId && docId !== savedIdRef.current) adoptDoc(docId);
        },
        onReasoning: (delta) => {
          if (r.thoughtStart === null) {
            r.thoughtStart = Date.now();
            setStreamPhase("thinking");
          }
          r.thought += delta;
          setLiveThought(r.thought);
        },
        onTool: makeOnTool(execLocal),
        onText: (delta) => {
          if (r.thoughtStart !== null && r.thoughtMs === null) {
            r.thoughtMs = Date.now() - r.thoughtStart;
            setStreamPhase("writing");
          }
          r.chatText += delta;
          setLiveText(r.chatText);
        },
        onDocDelta: (delta) => {
          r.docRaw += delta;
          setContent(extractStreamingDoc(r.docRaw));
        },
        onDoc: (content) => {
          r.docRaw = "";
          r.docContent = content;
          setContent(content);
        },
        onParked: (info) => {
          // ask_user 暂停：快照已落草稿库，本回合停在这里等回答（不产生 assistant 消息）；
          // 已写正文的服务端已在 parked 收尾落库，本地只做界面呈现
          if (info.docId && info.docId !== savedIdRef.current) adoptDoc(info.docId);
          setParked({
            runKey: info.runKey,
            questions: info.questions,
            thoughtSegs: roundSegs(r, opts.segsPrefix),
            exec: [...execLocal],
          });
          setContent(r.docContent ?? opts.prevContent);
        },
        onDone: (factsExtra, meta) => {
          // 本地同步持有快照：收尾紧随流结束，读 state 会拿到旧闭包值
          r.factsExtra = factsExtra ?? "";
          r.docId = meta?.docId;
          r.stopped = meta?.stopped === true;
        },
      },
      ac.signal,
    );
    // parked = ask_user 暂停：运行停在快照上等待回答，本回合没有产出，服务端已收尾
    if (end === "parked") return end;
    // 连接断了（页面关闭/网络断/停止端点掐了本地流）但生成仍在服务端进行：转观战模式继续看，
    // 终态由快照轮询带回（服务端落库完成后 loadCommits/loadDocs 刷新）
    if (end === "closed") {
      if (savedIdRef.current) setSpectateId(savedIdRef.current);
      return end;
    }
    // 落库已由服务端完成（ZCode：宿主拥有持久化），本地只组装界面状态并刷新版本/清单
    const stopped = r.stopped === true;
    const segs = roundSegs(r, opts.segsPrefix);
    const note = r.chatText.trim();
    const toolFactsNow = r.factsExtra ? `${opts.toolFactsBase}\n${r.factsExtra}` : opts.toolFactsBase;
    setToolFacts(toolFactsNow);
    const finalMessages: ChatMsg[] = [
      ...opts.messages,
      {
        role: "assistant",
        at: new Date().toISOString(),
        content: "",
        ...(note ? { note } : {}),
        action: "chat",
        ...(execLocal.length ? { exec: [...execLocal] } : {}),
        ...(segs.length ? { thoughtSegs: segs } : {}),
      },
      ...(stopped
        ? [{ role: "system", at: new Date().toISOString(), content: "对话已中止" } as ChatMsg]
        : []),
    ];
    setMessages(finalMessages);
    if (r.docId && r.docId !== savedIdRef.current) {
      adoptDoc(r.docId);
    } else {
      void loadDocs();
      if (savedIdRef.current) void loadCommits(savedIdRef.current);
    }
    return end;
  };

  // —— 对话驱动生成（流式）：AI 解读用户意图后直接生成/修改；意图不清模型调用 ask_user，
  //     运行暂停在快照上（parked 帧渲染待答表单），回答后 resumeAsk 续跑同一回合 ——
  const generate = async (
    instruction: string,
    attachments: Attachment[] = [],
    quote: string | null = null,
    /** 编辑重发专用：显式给定剔除后的对话与回退后的正文（旧闭包 state 会把已剔除的轮次带上） */
    base?: { messages: ChatMsg[]; content: string },
  ) => {
    if (streaming || parked || !canGenerate || !instruction.trim()) return;
    const prev = base?.content ?? content;
    setStreaming(true);
    setPendingAction("对话");
    setApproved([]);
    const baseMessages: ChatMsg[] = [
      ...(base?.messages ?? messages),
      { role: "user", at: new Date().toISOString(), content: instruction.trim() },
    ];
    setMessages(baseMessages);
    try {
      // 指令轮落库由服务端在请求入口完成（含新会话建行），客户端只管界面
      setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    const end = await runStream(
        {
          scene,
          docId: savedIdRef.current ?? undefined,
          advisorId: meta.needAdvisor ? advisorId : null,
          targetId: meta.needTarget ? targetId : null,
          wordLimit: sceneKey === "interview" ? interviewWords : undefined,
          mailIds: scene === "reply" ? effectiveMailIds : undefined,
          majorId: useMajorCascade ? majorId : undefined,
          duration,
          language,
          role: scene === "recommend" ? role : undefined,
          recommender: scene === "recommend" ? recommender.trim() || undefined : undefined,
          recommenderTitle: scene === "recommend" ? recommenderTitle.trim() || undefined : undefined,
          level: scene === "recommend" ? level : undefined,
          instruction,
          attachments,
          quote: quote ?? undefined,
          messages: base?.messages ?? messages,
          current: prev.trim() || undefined,
          // 服务端落库载荷（ZCode：宿主拥有持久化）：标题 + 勾选素材（同时进 prompt 注入）+ 锁基线参数
          title: title || defaultTitle(scene, {
            advisorName: advisor?.name,
            school: target?.school,
            majorName: major?.majorName || major?.majorCode || undefined,
            recommender: recommender || undefined,
          }),
          expIds: useMaterials ? expIds : [],
          awdIds: useMaterials ? awdIds : [],
          approved,
          toolFacts,
        },
        newRound(),
        [],
        { segsPrefix: [], prevContent: prev, toolFactsBase: toolFacts, messages: baseMessages },
      );
      if (end === "parked") return;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "生成失败");
    } finally {
      resetStreamUi();
    }
  };

  // —— ASK 续跑（ZCode 同机制）：答案作为 ask_user 工具结果注入服务端快照，重建对话前缀后续跑同一回合；
  //     不产生用户气泡；续跑产生的新思考是独立分段（ZCode：问答记录下另开思考块）；链式追问同样支持 ——
  const resumeAsk = async (p: ParkedState, answers: { question: string; answer: string }[]) => {
    if (streaming) return;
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
    // 新思考渲染为独立块：既有分段挂在上文，本段从空开始流式（ZCode：问答记录下另开思考块）
    setLiveThought("");
    setLiveThoughtSegs(p.thoughtSegs);
    setLiveText("");
    // 问答记录提交即显示：不等首个工具事件（ask 条目已在 execLocal，后续 onTool 全量覆盖）
    setLiveExec([...execLocal]);
    try {
      const end = await runStream(
        {
          scene,
          docId: savedId ?? undefined,
          advisorId: meta.needAdvisor ? advisorId : null,
          targetId: meta.needTarget ? targetId : null,
          wordLimit: sceneKey === "interview" ? interviewWords : undefined,
          mailIds: scene === "reply" ? effectiveMailIds : undefined,
          majorId: useMajorCascade ? majorId : undefined,
          duration,
          language,
          role: scene === "recommend" ? role : undefined,
          recommender: scene === "recommend" ? recommender.trim() || undefined : undefined,
          recommenderTitle: scene === "recommend" ? recommenderTitle.trim() || undefined : undefined,
          level: scene === "recommend" ? level : undefined,
          // 服务端落库载荷：续跑轮的对话前缀（含原指令轮）+ 素材/锁基线参数
          messages,
          current: content.trim() || undefined,
          title: title || defaultTitle(scene, {
            advisorName: advisor?.name,
            school: target?.school,
            majorName: major?.majorName || major?.majorCode || undefined,
            recommender: recommender || undefined,
          }),
          expIds: useMaterials ? expIds : [],
          awdIds: useMaterials ? awdIds : [],
          approved,
          toolFacts,
          resume: {
            runKey: p.runKey,
            answer: answers.map((a, i) => `${i + 1}. ${a.question}\n答：${a.answer || "（未回答）"}`).join("\n"),
          },
        },
        newRound(),
        execLocal,
        { segsPrefix: p.thoughtSegs, prevContent: content, toolFactsBase: toolFacts, messages },
      );
      // 链式追问：续跑中再次 ask 时也走 parked 早退——不落库、不清快照（已被新快照覆盖）。
      // 只有正常跑完（done）才消费旧快照草稿；主动终止（closed）保留现场
      if (end === "done") void clearDraft(p.runKey);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "续跑失败");
    } finally {
      resetStreamUi();
    }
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
      title: title || defaultTitle(scene, {
        advisorName: advisor?.name,
        school: target?.school,
        majorName: major?.majorName || major?.majorCode || undefined,
        recommender: recommender || undefined,
      }),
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
        mailIds: scene === "reply" ? effectiveMailIds : [],
        majorId: useMajorCascade ? majorId : undefined,
        approved,
        toolFacts,
        duration,
        language,
        speed,
        role,
        recommender,
        recommenderTitle,
        level,
      },
      advisorId: meta.needAdvisor ? advisorId : null,
      targetId: meta.needTarget ? targetId : null,
    });
    if (res.ok) {
      toast.success("邮件已保存");
      // 落库后草稿即过时，清掉
      if (savedId !== null) void clearDraft(`statement-doc-${savedId}`);
      setMessages(msgs);
      savedIdRef.current = res.doc.id;
      setSavedId(res.doc.id);
      rememberDoc(res.doc.scene, res.doc.id);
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

  /** 记住当前打开的会话（按场景）：刷新后优先回到它，而不是无脑落「最近一条」 */
  const rememberDoc = (docScene: string, id: number) => {
    localStorage.setItem(`statement-doc-${docScene}`, String(id));
  };

  const loadDoc = (d: DocRow) => {
    // 显式载入（点击/自动落会话）即恢复意图终结：此后 scene 以本会话为准
    pendingRestoreRef.current = null;
    // 此刻 content 还是旧会话的：先把未保存改动存为草稿，再替换（回到该会话时由 savedId effect 静默恢复）
    stashDraft();
    const next = sceneMeta(d.scene).key;
    setScene(next);
    router.replace(`/statement?scene=${next}`);
    rememberDoc(next, d.id);
    setAdvisorId(d.advisorId);
    setTargetId(d.targetId);
    setTitle(d.title);
    setTitleDirty(true);
    setContent(d.content);
    savedIdRef.current = d.id;
    headRef.current = null;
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
    setMailIds(Array.isArray(f.mailIds) ? (f.mailIds as number[]).filter(Number.isInteger) : null);
    setMajorId(typeof f.majorId === "number" ? f.majorId : null);
    setSelMajorSchool("");
    setSelMajorCollege("");
    setApproved(f.approved ?? []);
    setToolFacts(typeof f.toolFacts === "string" ? f.toolFacts : "");
    if (typeof f.duration === "string" && INTERVIEW_DURATIONS.includes(f.duration)) setDuration(f.duration);
    if (typeof f.language === "string" && INTERVIEW_LANGS.includes(f.language)) setLanguage(f.language);
    if (f.speed && typeof f.speed === "object") {
      const zh = Number((f.speed as Record<string, unknown>)["中文"]);
      const en = Number((f.speed as Record<string, unknown>)["英文"]);
      setSpeed((p) => ({
        中文: Number.isFinite(zh) ? clampInterviewSpeed(zh) : p["中文"],
        英文: Number.isFinite(en) ? clampInterviewSpeed(en) : p["英文"],
      }));
    }
    // 身份/职称/层次允许自定义（下拉可采纳输入值），恢复时非空才覆盖（新会话四框从空开始）
    if (typeof f.role === "string" && f.role.trim()) setRole(f.role);
    if (typeof f.recommenderTitle === "string" && f.recommenderTitle.trim()) setRecommenderTitle(f.recommenderTitle);
    if (typeof f.recommender === "string") setRecommender(f.recommender);
    if (typeof f.level === "string" && f.level.trim()) setLevel(f.level);
  };

  // 进入某板块（首进 / 换场景）自动落到该板块的最近一条未存档会话；没有历史就给全新空会话
  // （级联同样清空）。仅在场景变化时动作：清单刷新（置顶/重命名/生成落库）不打扰当前会话，
  // 「开启新对话」后的空会话因此得以保留。
  const prevSceneRef = useRef<StatementSceneKey | null>(null);
  useEffect(() => {
    if (!docs) return;
    // 挂载恢复意图还没落地（当帧 scene 仍是旧值——hydration 期 setScene 被吞）：先把 scene 推向
    // 意图场景并等下一帧，绝不用旧场景抢跑「自动落最近会话」
    if (pendingRestoreRef.current !== null && pendingRestoreRef.current !== scene) {
      setScene(pendingRestoreRef.current);
      return;
    }
    if (pendingRestoreRef.current !== null && pendingRestoreRef.current === scene) pendingRestoreRef.current = null;
    const sceneChanged = prevSceneRef.current !== scene;
    prevSceneRef.current = scene;
    if (!sceneChanged) return;
    const cur = savedId !== null ? docs.find((d) => d.id === savedId) : undefined;
    if (cur && cur.scene === scene) return;
    // 刷新后 savedId 为空：优先回到记住的那条（ls 按场景存当前会话 id），没有再落「最近一条」
    const rememberedId = Number(localStorage.getItem(`statement-doc-${scene}`) ?? 0) || null;
    const remembered = rememberedId
      ? docs.find((d) => d.id === rememberedId && d.scene === scene && !d.archivedAt)
      : undefined;
    const latest = docs
      .filter((d) => d.scene === scene && !d.archivedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (remembered) loadDoc(remembered);
    else if (latest) loadDoc(latest);
    else newDoc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, docs]);

  const deleteDoc = async (id: number) => {
    await deleteDocRequest(id);
    if (savedId === id) {
      savedIdRef.current = null;
      headRef.current = null;
      setSavedId(null);
    }
    void loadDocs();
  };

  // 存档：会话从侧栏消失，只在 AI 中心存档管理可见/恢复（恢复不经侧栏）
  const archiveDoc = async (id: number) => {
    await docAction(id, "archive");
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
    if (spectateId !== null) return; // 观战中不允许开新对话（等生成结束自动退出观战）
    stashDraft();
    localStorage.removeItem(`statement-doc-${scene}`);
    setContent("");
    savedIdRef.current = null;
    headRef.current = null;
    setSavedId(null);
    setCommits(null);
    setHeadId(null);
    setMessages([]);
    setApproved([]);
    setToolFacts("");
    setExpIds([]);
    setAwdIds([]);
    setMailIds(null);
    setTitleDirty(false);
    // 新对话不继承任何目标：右侧学校/学院/导师与目标院校全部清空，由用户重新选
    setAdvisorId(null);
    setSelSchool("");
    setSelCollege("");
    setSelMajorSchool("");
    setSelMajorCollege("");
    setMajorId(null);
    setTargetId(null);
    setRole("");
    setRecommenderTitle("");
    setRecommender("");
    setLevel("");
    setTitle(defaultTitle(scene, {}));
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
            // 空参 = URL 没写场景（裸 /statement）：场景已在挂载时按位置记忆恢复，这里不回退默认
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
          gateItems={spectateId !== null ? [] : gateItems}
          onGateItem={locateGateItem}
          gateKey={spectateId !== null ? undefined : `${sceneKey}:${savedId}`}
          files={materials}
          commits={commits ?? []}
          docTitle={displayTitle}
          scrollKey={savedId !== null ? `doc-${savedId}` : null}
          onSend={(text, atts, q) => void generate(text, atts, q)}
          onResumeAsk={(answers) => {
            if (parked) void resumeAsk(parked, answers);
          }}
          onStop={spectateId !== null ? undefined : stopStreaming}
          onEditRerun={editLastAndRerun}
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
          <StatementParams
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
