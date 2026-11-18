"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Paperclip, Plus, Quote, Send, Square, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { MaterialPicker } from "@/components/material-picker";
import { docPlain, docWords } from "@/lib/doc-html";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft-store";
import { UPLOAD_FOLDER } from "@/lib/files/folders";
import { type Attachment, type QuoteSelection } from "@/lib/writer";
import type { MaterialFile } from "@/lib/materials";
import { cn } from "@/lib/utils";

/**
 * 指令输入框：contenteditable 富文本，附件以「内嵌芯片」插在光标处，
 * 可随文本剪切/粘贴移动位置（区别于导师界面的独立芯片行）。
 * 发送时芯片按位置序列化为「[附件·名称]」标记，附件清单随 payload 传递。
 */
export function Composer({
  files,
  disabled,
  streaming = false,
  onStop,
  selections,
  onSend,
  onRemoveSelection,
  onClearSelections,
}: {
  files: MaterialFile[];
  disabled: boolean;
  /** 流式中：发送按钮变终止方块（ZCode 同款交互） */
  streaming?: boolean;
  onStop?: () => void;
  selections: QuoteSelection[];
  onSend: (instruction: string, attachments: Attachment[], quote: string | null) => void;
  onRemoveSelection: (id: string) => void;
  onClearSelections: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const savedRange = useRef<Range | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  // 指令草稿（草稿库）：含芯片的整段 HTML 防抖写透，挂载时恢复——刷新/关页/跳板块不丢
  const draftTimer = useRef(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      const d = await loadDraft<{ html?: string }>("composer");
      if (!alive || !d?.data?.html?.trim()) return;
      ref.current!.innerHTML = d.data.html;
      sync();
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 记录输入框内的光标：点弹层夺焦后插入芯片仍落回原位
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && ref.current?.contains(sel.anchorNode)) {
        savedRange.current = sel.getRangeAt(0).cloneRange();
      }
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  // 点外面关附件弹层
  useEffect(() => {
    if (!menu) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menu]);

  const sync = () => {
    const el = ref.current;
    // 只剩空壳（br/空 div）时清掉内容让占位符回来
    if (el && el.textContent === "" && !el.querySelector("[data-chip]")) el.innerHTML = "";
    setHasContent(!!el && (el.textContent !== "" || !!el.querySelector("[data-chip]")));
    // 指令草稿写透（防抖 400ms）：含芯片的整段 HTML；空则清草稿
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      const html = ref.current?.innerHTML ?? "";
      if (html.trim()) void saveDraft("composer", { html });
      else void clearDraft("composer");
    }, 400);
  };

  const restoreCaret = () => {
    const el = ref.current;
    if (!el) return null;
    const sel = window.getSelection();
    if (savedRange.current && el.contains(savedRange.current.startContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(savedRange.current);
      return savedRange.current;
    }
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(r);
    return r;
  };

  const insertChip = (id: number, name: string) => {
    const el = ref.current;
    if (!el) return;
    const r = restoreCaret();
    const chip = document.createElement("span");
    chip.contentEditable = "false";
    chip.dataset.chip = "1";
    chip.dataset.id = String(id);
    chip.dataset.label = name;
    chip.className = "chip-token";
    chip.title = name;
    const label = document.createElement("span");
    label.textContent = name;
    label.className = "chip-token-label";
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.title = "移除附件";
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      chip.remove();
      sync();
    });
    chip.append(label, del);
    if (r) r.insertNode(chip);
    else el.appendChild(chip);
    // 芯片后补空格并把光标落到其后，方便继续输入
    const space = document.createTextNode(" ");
    chip.after(space);
    const sel = window.getSelection();
    const after = document.createRange();
    after.setStartAfter(space);
    after.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(after);
    savedRange.current = after.cloneRange();
    setMenu(false);
    sync();
  };

  const uploadFiles = async (list: FileList) => {
    if (!list.length) return;
    setBusy(true);
    try {
      const body = new FormData();
      for (const f of Array.from(list)) body.append("files", f);
      body.append("folder", UPLOAD_FOLDER);
      const res = await fetch("/api/upload", { method: "POST", body });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "上传失败");
      for (const f of json.files ?? []) insertChip(Number(f.id), String(f.name));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  };

  /** DOM → 指令文本：芯片按所在位置转「[附件·名称]」标记 */
  const serialize = () => {
    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
      if (node instanceof HTMLElement) {
        if (node.dataset.chip) return `[附件·${node.dataset.label ?? ""}]`;
        if (node.tagName === "BR") return "\n";
        return Array.from(node.childNodes).map(walk).join("");
      }
      return "";
    };
    const el = ref.current;
    return el ? walk(el).trim() : "";
  };

  const send = () => {
    if (disabled) return;
    const el = ref.current;
    if (!el) return;
    const instruction = serialize();
    if (!instruction) return;
    const attachments = Array.from(el.querySelectorAll<HTMLElement>("[data-chip]")).map((c) => ({
      id: Number(c.dataset.id) || 0,
      name: c.dataset.label ?? "",
    }));
    // 引用注入：正文摘录带段落号（当前稿全文已在 prompt，无需邻段）；
    // 思考/邮件摘录附捕获时的就近窗口（±90 字），供模型理解位置周边
    let quoteText: string | null = null;
    if (selections.length) {
      const lines = selections.map((s) => {
        const excerpt = `“${docPlain(s.text).replace(/\s+/g, " ")}”`;
        if (s.para != null) return `- 第 ${s.para} 段摘录：${excerpt}`;
        return s.context ? `- 摘录：${excerpt}\n  附近内容：…${s.context}…` : `- 摘录：${excerpt}`;
      });
      quoteText = ["用户从工作台划选的摘录（正文摘录的段落号与当前稿一致）：", ...lines].join("\n");
    }
    onSend(instruction, attachments, quoteText);
    onClearSelections();
    el.innerHTML = "";
    setHasContent(false);
    savedRange.current = null;
    el.focus();
  };

  return (
    <div ref={rootRef} className="relative mt-1.5">
      {menu ? (
        <div className="absolute bottom-full left-0 z-50 mb-1">
          {/* 动态宽度：随最长文件名伸缩（对齐导师面板材料库弹层），超上限行内截断 + tooltip 兜底；overflow-hidden 保住圆角不被白底子项盖发白 */}
          <div className="w-max min-w-72 max-w-[440px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-lg" style={{ animation: "picker-in 160ms ease-out" }}>
            <MaterialPicker files={files} onPick={(f) => insertChip(f.id, f.name)} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              title="上传"
              className="flex w-full items-center gap-1.5 border-t border-border-subtle px-2.5 py-2 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50 disabled:text-neutral-300"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
              上传本地文件
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) void uploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        </div>
      ) : null}

      {/* ChatGPT 同款白色胶囊外壳：引用面板与输入行同住一个壳，1px 4% 环影、聚焦加深 */}
      <div className="rounded-[24px] bg-white px-2 py-2 shadow-[0_0_0_1px_rgba(0,0,0,0.04),0_4px_16px_rgba(0,0,0,0.04)] transition-shadow focus-within:shadow-[0_0_0_1px_rgba(0,0,0,0.10),0_4px_16px_rgba(0,0,0,0.05)]">
        {/* 引用列表（可多选）：随下一条指令完整注入，发送后自动清空；限高内滚防无限增高 */}
        {selections.length ? (
          <div className="mb-1.5 min-w-0 rounded-xl bg-blue-50/70 px-2 py-1.5 text-[12px] text-blue-700">
            <div className="flex items-center gap-1.5">
              <Quote size={12} className="shrink-0" />
              <span className="font-medium">对话引用（{selections.length}）</span>
              <span className="ml-auto shrink-0 tabular-nums text-blue-500/80">
                {selections.reduce((n, s) => n + docWords(s.text), 0)} 字
              </span>
              <button
                onClick={() => onClearSelections()}
                title="清空"
                className="shrink-0 rounded p-0.5 text-blue-400 transition-colors hover:bg-blue-100 hover:text-blue-700"
              >
                <X size={12} />
              </button>
            </div>
            <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
              {selections.map((s) => (
                <div
                  key={s.id}
                  title={s.label}
                  className="group/ref flex min-w-0 items-center gap-1.5 rounded-md bg-white/70 py-0.5 pl-1.5 pr-0.5"
                >
                  <span className="shrink-0 rounded bg-blue-100/80 px-1 text-[10px] leading-4 text-blue-600">
                    {s.para != null ? `第 ${s.para} 段` : s.context ? "摘录" : "整稿"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-blue-700/80">
                    {docPlain(s.text).replace(/\s+/g, " ")}
                  </span>
                  <button
                    onClick={() => onRemoveSelection(s.id)}
                    title="移除"
                    className="shrink-0 rounded p-0.5 text-blue-400 opacity-0 transition-opacity hover:bg-blue-100 hover:text-blue-700 group-hover/ref:opacity-100"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex items-end gap-1">
          <button
            type="button"
            onClick={() => setMenu((m) => !m)}
            disabled={disabled}
            title="附件"
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors",
              menu ? "bg-black/5 text-neutral-700" : "text-neutral-500 hover:bg-black/5 hover:text-neutral-700",
              disabled && "cursor-default text-neutral-300",
            )}
          >
            <Paperclip size={16} />
          </button>
          <div
            ref={ref}
            contentEditable={!disabled}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            data-chip-composer
            data-placeholder="输入修改意见或模板"
            onInput={sync}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            onPaste={(e) => {
              // 剪切/复制芯片的粘贴保持原样；外部纯文本只收文字，防止带进杂样式
              const html = e.clipboardData?.getData("text/html") ?? "";
              if (html.includes("data-chip")) return;
              const text = e.clipboardData?.getData("text/plain") ?? "";
              if (text) {
                e.preventDefault();
                document.execCommand("insertText", false, text);
              }
            }}
            className="chip-composer max-h-40 min-h-9 flex-1 overflow-y-auto whitespace-pre-wrap px-1.5 py-2 text-[14px] leading-[1.625] text-[#0d0d0d] outline-none"
          />
          {streaming && onStop ? (
            // 终止方块（ZCode 同款：流式中发送钮变停止钮）
            <button
              type="button"
              onClick={onStop}
              title="停止生成"
              aria-label="停止生成"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-700"
            >
              <Square size={12} className="fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={disabled || !hasContent}
              title="发送"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-700 disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400"
            >
              <Send size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
