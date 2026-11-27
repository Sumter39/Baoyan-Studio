/**
 * Agent 对话的公共形状（AI 文书与课程学习共用，只此一份）：
 * 执行记录、思考分段、消息、引用、ask_user 待答、工具帧 → 执行记录的转换。
 */

import { ARTIFACT_TOOL_IDS, TOOL_METADATA } from "@/lib/ai/tool-meta";

/** 生成工具名 → 前端显示名（执行记录与系统提示词共用） */
export const AI_TOOL_LABELS: Record<string, string> = Object.fromEntries(
  TOOL_METADATA.map((meta) => [meta.id, meta.execLabel]),
);

/** 工件写入工具（对话区之外的正文通道）：执行记录的「写入 N 字」按这套识别 */
export const ARTIFACT_TOOLS = new Set<string>(ARTIFACT_TOOL_IDS);

/** 执行记录条目（ZCode 同款）：工具调用与意图澄清都进当轮 assistant 消息的 exec，折叠列表可回看 */
export type ExecEntry = {
  kind: "tool" | "ask";
  /** 展示名：工具用中文标签（AI_TOOL_LABELS），ask 固定「意图澄清」 */
  label: string;
  /** 工具：查询关键词；ask：问题全文 */
  detail?: string;
  /** 结果：工具「取回/写入 N 字 / 无匹配 / 失败 · 原因」；ask「已回答：X」（作答时回填） */
  out?: string;
  tone?: "ok" | "fail" | "ask";
  at: string;
};

/** 思考分段（ZCode：思考按消息内出现顺序渲染成独立块）：段 0 = 询问前，段 n = 第 n 次作答续跑后的思考 */
export type ThoughtSeg = { text: string; ms?: number };

/** 本轮引用的会话附件标识（随消息落库，编辑重发时据此回填附件卡与计算摘除差集；只存标识不存内容） */
export type TurnKeyRef = { key: string; name: string; ext: string; image?: boolean; assetPath?: string; id?: number; size?: number };

/** 对话轮次：user = 用户指令，assistant = 当轮说明（正文走工件工具，不在 content 里），system = 事件行 */
export type ChatMsg = {
  /** 用户消息稳定 id（服务端生成并落库）：图片锚定注入的 turnAnchor 指向它 */
  uuid?: string;
  /** 本轮引用的会话附件标识（user 消息专用；服务端落库与客户端本地各存一份，口径一致） */
  aKeys?: TurnKeyRef[];
  role: "user" | "assistant" | "system";
  at: string;
  /** 正文（writer 旧轮次=产出正文；输出分工后 assistant 轮此字段为空） */
  content: string;
  /** agent 对话区说明（输出分工：文本回复只在对话区，与正文分离） */
  note?: string;
  /** 本轮贴图（asset GET URL / data URL）：气泡里渲染缩略图；落库的是 aKeys 标识，刷新后由服务端按它展开 */
  images?: string[];
  action?: string;
  /** 本轮执行记录：工具调用 + 询问，随消息落库 */
  exec?: ExecEntry[];
  /** 思考分段：渲染顺序 = 段0 → 问答记录 → 段1.. → 正文（ZCode 同序）；旧数据的 thought/thoughtMs 读时折算成单段 */
  thoughtSegs?: ThoughtSeg[];
  /** 旧数据思考单字段（读兼容，新写入一律 thoughtSegs） */
  thought?: string;
  thoughtMs?: number;
};

/** 划选摘录引用（可多选，ZCode 同款限额 ≤8 条/单条 ≤8000 字/总 ≤16000 字）：来源标签 + 段落号（null=无段落锚点的来源）+ 就近上下文 */
export type QuoteSelection = { id: string; label: string; text: string; para: number | null; context?: string };

/** ask_user 的一道待答问题（ZCode elicitation 同构：单选/多选 + 编号选项行 + 编号自定义回答行） */
export type PendingQuestion = {
  question: string;
  /** 2~4 个可选项；空数组 = 仅自定义回答行 */
  options: string[];
  /** 多选题（checkbox 勾选，答案为所选项顿号拼接） */
  multiSelect?: boolean;
  /** 用户作答（提交后回填；单选=所选项，多选=所选项顿号拼接，自定义=输入文本） */
  answer?: string;
};

/** 挂起状态：ask_user 暂停待答 / 工件写入前的编辑态门禁（快照在服务端草稿库，跨刷新/重启恢复） */
export type ParkedState = {
  runKey: string;
  kind: "ask" | "write-gate";
  questions?: PendingQuestion[];
  thoughtSegs: ThoughtSeg[];
  exec: ExecEntry[];
};

/** 工具调用入参 JSON → 执行记录展示详情（keyword 入参转「关键词「x」」，其余原样截断） */
export function formatToolDetail(detail?: string): string | undefined {
  if (!detail) return undefined;
  try {
    const j = JSON.parse(detail) as { keyword?: unknown; count?: unknown };
    if (typeof j.keyword === "string" && j.keyword.trim()) return `关键词「${j.keyword.trim()}」`;
    if (typeof j.count === "number") return `${j.count} 题`;
  } catch {}
  return detail.length > 60 ? `${detail.slice(0, 60)}…` : detail;
}

/** 工具帧序列 → 执行记录条目（服务端落库与观战端共用，与客户端 makeOnTool 同规则：
 *  call 入列（ask_user → ask 条目）、result/error 回填最近同工具未决条目、retry 在未决条目上标注重试次数） */
export function execFromFrames(
  frames: { phase: "call" | "result" | "error" | "retry"; name: string; detail?: string; data?: Record<string, unknown>; at?: string }[],
): ExecEntry[] {
  const exec: ExecEntry[] = [];
  for (const ev of frames) {
    const label = AI_TOOL_LABELS[ev.name] ?? ev.name;
    const at = ev.at ?? new Date().toISOString();
    if (ev.name === "ask_user" && ev.phase === "call") {
      let q = ev.detail ?? "";
      try {
        const j = JSON.parse(ev.detail ?? "") as { questions?: { question?: string }[] };
        if (j.questions?.length) q = `${j.questions.length} 题：${j.questions.map((x) => x.question).join(" / ")}`;
      } catch {}
      exec.push({ kind: "ask", label, detail: q.length > 80 ? `${q.slice(0, 80)}…` : q, at });
    } else if (ev.phase === "call") {
      exec.push({ kind: "tool", label, detail: formatToolDetail(ev.detail), at });
    } else if (ev.phase === "retry") {
      const pending = [...exec].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
      if (pending) pending.detail = `${pending.detail ?? label} · 重试第 ${ev.data?.attempt ?? 1} 次`;
    } else {
      const pending = [...exec].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
      if (pending) {
        pending.out =
          ev.name === "generate_quiz_questions"
            ? ev.phase === "error"
              ? `失败 · ${ev.detail ?? "未知错误"}`
              : (ev.detail ?? "已加入练习")
            : ev.phase === "error"
              ? `失败 · ${ev.detail ?? "未知错误"}`
              : `${ARTIFACT_TOOLS.has(ev.name) ? "写入" : "取回"} ${ev.detail ?? 0} 字`;
        pending.tone = ev.phase === "error" ? "fail" : "ok";
      }
    }
  }
  return exec;
}

/** 工件工具流式入参提取：参数以 JSON 增量下发（{"content":"…"}），从中容错还原已生成的正文。
 *  残缺的转义序列（尾部 \、不完整 \uXXXX）等下一个增量到齐再解析 */
export function extractStreamingDoc(raw: string): string {
  const k = raw.indexOf('"content"');
  if (k === -1) return "";
  const colon = raw.indexOf(":", k + 9);
  if (colon === -1) return "";
  let i = colon + 1;
  while (i < raw.length && raw[i] !== '"') i++;
  if (i >= raw.length) return "";
  i += 1;
  let out = "";
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '"') break;
    if (ch !== "\\") {
      out += ch;
      i += 1;
      continue;
    }
    const n = raw[i + 1];
    if (n === undefined) break;
    if (n === '"') { out += '"'; i += 2; }
    else if (n === "\\") { out += "\\"; i += 2; }
    else if (n === "/") { out += "/"; i += 2; }
    else if (n === "n") { out += "\n"; i += 2; }
    else if (n === "t") { out += "\t"; i += 2; }
    else if (n === "r") { out += "\r"; i += 2; }
    else if (n === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 6;
    } else { out += n; i += 2; }
  }
  return out;
}
