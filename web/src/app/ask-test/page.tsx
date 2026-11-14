"use client";

import { useEffect, useRef, useState } from "react";

import { AskCard, ChatPanel, ThoughtBlock } from "@/components/statement-chat";
import { toDocHtml, docWords } from "@/lib/doc-html";
import { toast } from "@/lib/toast";
import type { ChatMsg, CommitRow, ExecEntry, ParkedState, PendingQuestion, ThoughtSeg } from "@/lib/statement";

// —— 临时测试页（/ask-test）：ask_user + 输出分工全链路验收用。
// 真实 ChatPanel 组件 + mock 流式驱动器（不调真实模型，发送指令即随机播放预写剧本）；
// 挂起态可完整操控（多题逐答、多选、键盘、× 放弃），验收后整页可删 ——

const now = () => new Date().toISOString();
const T = (m: number, s: number) => `2026-11-14T10:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.000`;

const LETTER_A =
  "<p>　　尊敬的李老师：</p><p>　　您好！我是同济大学数据科学与大数据技术专业的肖逸恺，学分绩点 4.81/5.0、专业排名 4/40，在推荐系统与 RAG 检索增强方向有过完整实践，期待加入您的课题组。</p><p>　　此致</p><p>敬礼！</p>";
const LETTER_B =
  "<p>　　李老师您好！</p><p>　　我是肖逸恺，同济大学数据科学与大数据技术专业 2023 级本科生。阅读您近期关于检索增强生成的工作后深有共鸣，希望能有机会加入课题组参与相关研究。</p>";
const THOUGHT_W = "用户指令明确……先查一下经历素材确认细节，再按「开头自报家门—匹配度证明—结尾请求回复」的结构组织正文。";
const NOTE_W = "写作思路：开头自报家门与来意，中段用绩点与推荐系统实践证明匹配度，结尾礼貌请求回复。材料库中暂未检索到与老师方向直接相关的论文，建议后续补充。";
const THOUGHT_A = "指令比较笼统……篇幅、侧重点都没说清楚。信息不足，调用 ask_user 先确认再动笔。";
const QUESTIONS: PendingQuestion[] = [
  { question: "篇幅希望控制在多长？", options: ["1 分钟（约 300 字）", "3 分钟（约 800 字）"] },
  { question: "重点突出哪些方面？（可多选）", options: ["科研经历", "竞赛荣誉", "实践项目"], multiSelect: true },
];
const words = (html: string) => html.replace(/<[^>]+>/g, "").length;

/** 简化邮件区（模仿右栏成稿区：白卡 + 内容 + 字数） */
function MiniDocPane({ doc }: { doc: string }) {
  return (
    <aside className="flex w-[320px] shrink-0 flex-col rounded-xl border-[0.5px] border-black/10 bg-neutral-50 p-2">
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="text-[12px] font-medium text-neutral-500">邮件 · 文件（mock）</span>
        <span className="text-[11px] tabular-nums text-neutral-400">{docWords(doc)} 字</span>
      </div>
      <div className="min-h-[460px] flex-1 rounded-xl bg-white px-4 py-3 shadow-[0_0_0_1px_rgba(0,0,0,0.05)]">
        {doc ? (
          <div className="min-w-0 [&_p]:m-0 [&_p]:mb-2" dangerouslySetInnerHTML={{ __html: toDocHtml(doc) }} />
        ) : (
          <div className="text-[12px] text-neutral-300">空文件 —— 发送指令让 agent 写入</div>
        )}
      </div>
    </aside>
  );
}

const INIT_COMMIT: CommitRow = { id: 1, parentId: null, at: T(0, 1), action: "init", content: "", patch: null, additions: 0, deletions: 0, words: 0, messageIndex: null };

/** 可操控工作台：真实 ChatPanel + mock 驱动器（随机剧本：直接写 / ask_user 挂起→作答→续跑） */
function Playground({ resetKey }: { resetKey: number }) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamPhase, setStreamPhase] = useState<"thinking" | "writing" | null>(null);
  const [liveThought, setLiveThought] = useState("");
  const [liveSegs, setLiveSegs] = useState<ThoughtSeg[]>([]);
  const [liveExec, setLiveExec] = useState<ExecEntry[]>([]);
  const [liveText, setLiveText] = useState("");
  const [parked, setParked] = useState<ParkedState | null>(null);
  const [doc, setDocState] = useState("");
  const docRef = useRef("");
  const [commits, setCommits] = useState<CommitRow[]>([INIT_COMMIT]);
  const nextId = useRef(2);
  const setDoc = (v: string) => {
    docRef.current = v;
    setDocState(v);
  };
  const messagesRef = useRef<ChatMsg[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => () => clearTimers(), []);
  useEffect(() => {
    if (resetKey === 0) return;
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => {
    const t = window.setTimeout(fn, ms);
    timers.current.push(t);
  };
  const feed = (setter: (v: string) => void, text: string, chunks: number, step: number, start: number) => {
    const size = Math.ceil(text.length / chunks) || 1;
    for (let i = 1; i <= chunks; i++) later(() => setter(text.slice(0, size * i)), start + step * i);
    return start + step * chunks;
  };
  const reset = () => {
    clearTimers();
    setMessages([]);
    messagesRef.current = [];
    setStreaming(false);
    setStreamPhase(null);
    setLiveThought("");
    setLiveSegs([]);
    setLiveText("");
    setLiveExec([]);
    setParked(null);
    setDoc("");
    setCommits([INIT_COMMIT]);
    nextId.current = 2;
    toast("已重置");
  };

  const finishRound = (base: ChatMsg[], execLocal: ExecEntry[], note: string, segs: ThoughtSeg[]) => {
    const noteTrim = note.trim();
    const assistant: ChatMsg = {
      role: "assistant",
      at: now(),
      content: "",
      ...(noteTrim ? { note: noteTrim } : {}),
      action: "chat",
      ...(execLocal.length ? { exec: [...execLocal] } : {}),
      ...(segs.length ? { thoughtSegs: segs } : {}),
    };
    const finalMessages = [...base, assistant];
    setMessages(finalMessages);
    messagesRef.current = finalMessages;
    const letter = docRef.current;
    const id = nextId.current;
    nextId.current += 1;
    setCommits((cur) => [
      ...cur,
      {
        id,
        parentId: cur[cur.length - 1]?.id ?? null,
        at: now(),
        action: "chat",
        content: letter,
        patch: "[]",
        additions: 1,
        deletions: 0,
        words: words(letter),
        messageIndex: finalMessages.length - 1,
      },
    ]);
    setStreaming(false);
    setStreamPhase(null);
    setLiveThought("");
    setLiveSegs([]);
    setLiveText("");
    setLiveExec([]);
    toast("本轮完成（mock）");
  };

  const runWriteDoc = (
    base: ChatMsg[],
    execLocal: ExecEntry[],
    note: string,
    segs: ThoughtSeg[],
    doneAt: number,
    letter: string,
  ) => {
    later(() => {
      execLocal.push({ kind: "tool", label: "写入邮件", at: now() });
      setLiveExec([...execLocal]);
      // write_doc 覆盖写入：从空开始按 token 粒度流式（~55ms/步），不再先全量后清零
      setDoc("");
      const chunks = Math.max(4, Math.ceil(letter.length / 14));
      const size = Math.ceil(letter.length / chunks);
      const step = 55;
      for (let i = 1; i <= chunks; i++) later(() => setDoc(letter.slice(0, size * i)), i * step);
      later(() => {
        setDoc(letter);
        execLocal[execLocal.length - 1] = { ...execLocal[execLocal.length - 1], out: `${words(letter)} 字`, tone: "ok" };
        setLiveExec([...execLocal]);
        finishRound(base, execLocal, note, segs);
      }, chunks * step + 150);
    }, doneAt);
  };

  const onSend = (instruction: string) => {
    if (streaming || parked) return;
    setStreaming(true);
    setStreamPhase("thinking");
    setLiveSegs([]);
    const userMsg: ChatMsg = { role: "user", at: now(), content: instruction };
    const base = [...messagesRef.current, userMsg];
    setMessages(base);
    messagesRef.current = base;
    const execLocal: ExecEntry[] = [];
    // 剧本选择：「不问/直接写」强制写剧本；含「问」强制 ask_user；否则随机（40% ask）
    const forceWrite = /不问|直接写/.test(instruction);
    const wantAsk = forceWrite ? false : /问|ask|确认/i.test(instruction) || Math.random() < 0.4;
    if (wantAsk) {
      // —— ask_user 剧本：思考 → 挂起（2 题：单选 + 多选）→ 等用户作答 ——
      const t = feed(setLiveThought, THOUGHT_A, 5, 130, 400);
      later(
        () => {
          execLocal.push({
            kind: "ask",
            label: "意图澄清",
            detail: `${QUESTIONS.length} 题：${QUESTIONS.map((q) => q.question).join(" / ")}`,
            at: now(),
          });
          setLiveExec([...execLocal]);
          setParked({ runKey: "mock-ask", questions: QUESTIONS, thoughtSegs: [{ text: THOUGHT_A, ms: 4000 }], exec: [...execLocal] });
          setStreaming(false);
          setStreamPhase(null);
          setLiveThought("");
          setLiveText("");
          setLiveExec([]);
        },
        t + 300,
      );
      return;
    }
    // —— 直接写剧本 ——
    let t = feed(setLiveThought, THOUGHT_W, 6, 120, 400);
    later(() => setStreamPhase("writing"), t);
    t = feed(setLiveText, NOTE_W, 5, 140, t + 100);
    const letter = Math.random() < 0.5 ? LETTER_A : LETTER_B;
    runWriteDoc(base, execLocal, NOTE_W, [{ text: THOUGHT_W, ms: 4000 }], t + 100, letter);
  };

  const onResumeAsk = (answers: { question: string; answer: string }[]) => {
    const p = parked;
    if (!p || streaming) return;
    setParked(null);
    setStreaming(true);
    setStreamPhase("thinking");
    const base = messagesRef.current;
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
    setLiveExec([...execLocal]);
    // ZCode：续跑的新思考独立成块——既有段挂上文（liveSegs），本段从空开始流式
    setLiveSegs(p.thoughtSegs);
    let t = 400;
    const cont = "用户已确认……按选择组织正文并写入邮件。";
    t = feed(setLiveThought, cont, 4, 120, t);
    later(() => setStreamPhase("writing"), t);
    const note = `已按你的选择（${answers.map((a) => a.answer).join("、")}）写入邮件正文。`;
    t = feed(setLiveText, note, 4, 140, t + 100);
    // 答案驱动剧本：选「3 分钟」写长版
    const pickedLong = answers.some((a) => a.answer.includes("3 分钟"));
    runWriteDoc(base, execLocal, note, [...p.thoughtSegs, { text: cont, ms: 4000 }], t + 100, pickedLong ? LETTER_A : LETTER_B);
  };
  return (
    <div className="flex gap-3">
      <div className="min-w-0 flex-1 rounded-xl border-[0.5px] border-black/10 bg-neutral-50 p-2">
        <ChatPanel
          messages={messages}
          streaming={streaming}
          streamPhase={streamPhase}
          liveThought={liveThought}
          liveThoughtSegs={liveSegs}
          liveExec={liveExec}
          liveText={liveText}
          parked={parked}
          pendingAction="对话"
          canSend
          files={[]}
          commits={commits}
          docTitle="套磁信 · mock"
          onSend={(text) => onSend(text)}
          onAnswerAsk={() => {}}
          onResumeAsk={onResumeAsk}
          onEditMessage={(idx, text) => setMessages((cur) => cur.map((m, i) => (i === idx ? { ...m, content: text } : m)))}
          selections={[]}
          onRemoveSelection={() => {}}
          onClearSelections={() => {}}
        />
      </div>
      <MiniDocPane doc={doc} />
    </div>
  );
}

export default function AskTestPage() {
  const [resetKey, setResetKey] = useState(0);
  return (
    <main className="h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-[1100px] space-y-10 px-6 py-8">
        <header className="border-b border-neutral-100 pb-4">
          <div className="flex items-center justify-between">
            <h1 className="text-[18px] font-semibold text-neutral-900">ask_user · 输出分工 全链路验收</h1>
            <button
              onClick={() => setResetKey((k) => k + 1)}
              className="rounded-lg border border-neutral-200 px-3 py-1.5 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50"
            >
              重置工作台
            </button>
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-neutral-400">
            上方为<b className="font-medium text-neutral-600">真实 ChatPanel 组件</b>（与 AI 文书面板同一份代码），驱动器 mock（不调真实模型，随机播放预写剧本）：
            发送任意指令 → agent 说明进对话区、邮件经 write_doc 写入右侧文件区；指令含「问」或随机触发{" "}
            <span className="text-neutral-600">ask_user 挂起</span>——多题逐答（编号选项行/多选 checkbox/自定义回答行/上一题下一题/提交）、
            键盘：方向键/Tab 移动、空格选中、Enter 提交，右上角 × = 放弃本轮。
            <span className="ml-1 text-amber-600">验收后整页删除。</span>
          </p>
        </header>

        <section className="min-w-0">
          <div className="mb-2 flex items-baseline gap-2">
            <span className="rounded-md bg-neutral-900 px-1.5 py-0.5 text-[11px] font-medium text-white">P1</span>
            <h3 className="text-[14px] font-semibold text-neutral-800">可操控工作台（真实组件 · mock 驱动）</h3>
          </div>
          <p className="mb-2 text-[12px] leading-relaxed text-neutral-400">
            试试：直接发送一段指令看「说明 + 写邮件」；或发送包含「问」的指令（如「问我几个问题再写」）走 ask_user 挂起，逐题作答（答案会驱动正文长短），看执行记录与问答记录如何回填。
          </p>
          <Playground resetKey={resetKey} />
        </section>

        <div className="space-y-8">
          <h2 className="text-[15px] font-semibold text-neutral-900">静态参照（旧数据兼容形态）</h2>
          <section className="min-w-0">
            <div className="mb-2 flex items-baseline gap-2">
              <span className="rounded-md bg-neutral-900 px-1.5 py-0.5 text-[11px] font-medium text-white">L1</span>
              <h3 className="text-[14px] font-semibold text-neutral-800">旧数据遗留 · 已答记录</h3>
            </div>
            <p className="mb-2 text-[12px] leading-relaxed text-neutral-400">
              [ASK] 文本协议时代的独立询问卡（answer 已回写），按问答记录渲染，零迁移。
            </p>
            <div className="rounded-2xl bg-neutral-50 px-3 py-4">
              <div className="mx-auto flex max-w-[640px] flex-col gap-5 px-1">
                <AskCard
                  m={{
                    role: "assistant",
                    at: T(9, 40),
                    content: "篇幅按 1 分钟还是 3 分钟折算？",
                    ask: { question: "篇幅按 1 分钟还是 3 分钟折算？", options: ["1 分钟", "3 分钟"], answer: "3 分钟", answeredAt: T(30, 5) },
                    exec: [
                      { kind: "tool", label: "经历素材", detail: "关键词「科研」", out: "取回 2.3k 字", tone: "ok", at: T(29, 20) },
                      { kind: "ask", label: "意图澄清", detail: "篇幅按 1 分钟还是 3 分钟折算？", out: "已回答：3 分钟", tone: "ask", at: T(30, 12) },
                    ],
                    thought: "需要先澄清篇幅口径……",
                    thoughtMs: 3200,
                  }}
                  live={false}
                  onAnswerAsk={() => {}}
                />
              </div>
            </div>
          </section>

          <section className="min-w-0">
            <div className="mb-2 flex items-baseline gap-2">
              <span className="rounded-md bg-neutral-900 px-1.5 py-0.5 text-[11px] font-medium text-white">L2</span>
              <h3 className="text-[14px] font-semibold text-neutral-800">旧数据遗留 · 已处理灰态</h3>
            </div>
            <p className="mb-2 text-[12px] leading-relaxed text-neutral-400">非栈顶的无答案旧卡：灰态问题行直接排在流内，不可点。</p>
            <div className="rounded-2xl bg-neutral-50 px-3 py-4">
              <div className="mx-auto flex max-w-[640px] flex-col gap-5 px-1">
                <AskCard
                  m={{ role: "assistant", at: T(9, 40), content: "落款用「肖逸恺」还是加联系方式？", ask: { question: "落款用「肖逸恺」还是加联系方式？", options: ["只用姓名", "姓名 + 联系方式"] } }}
                  live={false}
                  onAnswerAsk={() => {}}
                />
              </div>
            </div>
          </section>
        </div>

        <footer className="border-t border-neutral-100 pt-4 text-[12px] text-neutral-400">
          细节把控点参考：挂起态三件套排布（执行记录/思考/表单）· 编号选项行的整行观感与多选勾选态 · 上一题/下一题/提交布局 ·
          键盘导航 · agent 说明文本与 diff 卡的相对位置 · 邮件区直播写入 · 答案驱动正文（选 3 分钟出长版）。
        </footer>
      </div>
    </main>
  );
}
