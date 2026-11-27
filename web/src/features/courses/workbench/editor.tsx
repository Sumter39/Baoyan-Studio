"use client";

import { Tip } from "@/components/ui/tooltip";
import { ImagePlus, Loader2, Save, Sigma, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { removeSessionMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { toast } from "@/lib/toast";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { figureMarkdown, parseDraft, type DraftDoc } from "@/features/courses/md";
import { type FigureMap } from "@/features/courses/md-view";
import { type SourceEditorApi } from "@/features/courses/workbench/codemirror";
import { FormulaPanel } from "@/features/courses/workbench/insert-panels";
import { DocView, type DocScrollTarget } from "@/features/courses/workbench/panes";
import { type WorkbenchChapter, type WorkbenchFile } from "@/features/courses/workbench/tabs";

const MarkdownSourceEditor = dynamic(
  () => import("@/features/courses/workbench/codemirror").then((m) => m.MarkdownSourceEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-[12px] text-neutral-400">编辑器加载中…</div>
    ),
  },
);

export type DocSaveResult = {
  name: string;
  chapters: WorkbenchChapter[];
  removedIds: number[];
  stats: { kept: number; created: number; removed: number };
  md: string;
  /** 保存时光标所在草稿章下标（用于保存后切对话上下文） */
  cursorDraftIndex: number;
};

export type DocEditorApi = {
  save: () => Promise<DocSaveResult | null>;
  getValue: () => string;
  getVisibleLine: () => number;
  discardMemory: () => void;
};

const iconBtn =
  "flex size-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-700 disabled:pointer-events-none disabled:opacity-40";
const segmentBtn = (on: boolean) =>
  cn(
    "h-7 rounded-[5px] px-2.5 text-[11.5px] transition-colors",
    on ? "bg-white text-[#171717] shadow-xs" : "text-neutral-500 hover:text-neutral-700",
  );

function chapterIndexAtLine(draft: DraftDoc, line: number) {
  let index = 0;
  draft.chapters.forEach((c, i) => {
    if (c.startLine <= line) index = i;
  });
  return index;
}

/** 正文编辑：整份源码 + 预览切换、公式/图片插入、保存与草稿保护；左栏草稿大纲由上层接收 */
export function DocEditor({
  courseId,
  courseName,
  initialMd,
  initialLine = 1,
  jump = null,
  figureMap,
  mode,
  active,
  scrollTarget,
  memoryKey,
  apiRef,
  onDirtyChange,
  onOutline,
  onCursorLine,
  onVisibleChapter,
  onModeChange,
  onSaved,
  onRequestDone,
}: {
  courseId: number;
  courseName: string;
  initialMd: string;
  initialLine?: number;
  /** 左栏点章节/小节：跳到源码行（smooth 带滚动动画）；nonce 保证同一行可重复触发 */
  jump?: { line: number; nonce: number; smooth?: boolean } | null;
  figureMap: FigureMap;
  mode: "edit" | "preview";
  active: boolean;
  scrollTarget: DocScrollTarget | null;
  memoryKey?: string;
  apiRef: MutableRefObject<DocEditorApi | null>;
  onDirtyChange: (dirty: boolean) => void;
  onOutline: (draft: DraftDoc) => void;
  onCursorLine: (line: number) => void;
  onVisibleChapter: (chapterId: number, headingAnchor: string | null, fraction: number) => void;
  onModeChange: (mode: "edit" | "preview") => void;
  onSaved: (result: DocSaveResult) => void;
  onRequestDone: () => void;
}) {
  const sourceRef = useRef<SourceEditorApi | null>(null);
  const mdRef = useRef(initialMd);
  const baselineMdRef = useRef(initialMd);
  const memoryKeyRef = useRef(memoryKey);
  const modeRef = useRef(mode);
  const memoryDiscardedRef = useRef(false);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const outlineTimer = useRef<number | null>(null);
  const saveHandlerRef = useRef<() => Promise<DocSaveResult | null>>(async () => null);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<DraftDoc | null>(null);
  /** 上次预览解析的缓存：内容没变（源↔预览来回切）时直接复用，不再全文 parseDraft */
  const previewCacheRef = useRef<{ md: string; doc: DraftDoc } | null>(null);
  const [uploadedFigures, setUploadedFigures] = useState<WorkbenchFile[]>([]);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const onOutlineRef = useRef(onOutline);
  const onDirtyChangeRef = useRef(onDirtyChange);
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onOutlineRef.current = onOutline;
  }, [onOutline]);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);
  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);
  useEffect(() => {
    memoryKeyRef.current = memoryKey;
    modeRef.current = mode;
  }, [memoryKey, mode]);

  const previewFigureMap = useMemo<FigureMap>(() => {
    const map = { ...figureMap };
    for (const f of uploadedFigures) map[f.name.toLowerCase()] = f.id;
    return map;
  }, [figureMap, uploadedFigures]);

  function setDirtyState(next: boolean) {
    if (dirtyRef.current === next) return;
    dirtyRef.current = next;
    setDirty(next);
    onDirtyChangeRef.current(next);
  }

  function persistMemory() {
    const key = memoryKeyRef.current;
    if (!key || memoryDiscardedRef.current) return;
    writeSessionMemory(key, {
      md: mdRef.current,
      baselineMd: baselineMdRef.current,
      line: sourceRef.current?.getVisibleLine() ?? 1,
      mode: modeRef.current,
    });
  }

  function discardMemory() {
    memoryDiscardedRef.current = true;
    const key = memoryKeyRef.current;
    if (key) removeSessionMemory(key);
  }

  function scheduleOutline() {
    if (outlineTimer.current) window.clearTimeout(outlineTimer.current);
    outlineTimer.current = window.setTimeout(() => {
      onOutlineRef.current(parseDraft(mdRef.current));
    }, 150);
  }

  function handleChange(value: string) {
    memoryDiscardedRef.current = false;
    mdRef.current = value;
    setDirtyState(value !== baselineMdRef.current);
    scheduleOutline();
    persistMemory();
  }

  function handleCursorLine(line: number) {
    onCursorLine(line);
    persistMemory();
  }

  async function doSave(md: string, draft: DraftDoc): Promise<DocSaveResult | null> {
    if (savingRef.current) return null;
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await fetch(`/api/learn/courses/${courseId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ md }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        name?: string;
        chapters?: WorkbenchChapter[];
        removedIds?: number[];
        removedFigures?: number;
        stats?: { kept: number; created: number; removed: number };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.chapters) {
        toast.error(json?.error ?? "保存失败");
        return null;
      }
      baselineMdRef.current = md;
      // 保存请求期间可能又输入了内容：继续按未保存处理，不把新改动吞掉
      const current = sourceRef.current?.getValue() ?? md;
      setDirtyState(current !== md);
      if (current === md) discardMemory();
      else {
        memoryDiscardedRef.current = false;
        persistMemory();
      }
      const result: DocSaveResult = {
        name: json.name ?? courseName,
        chapters: json.chapters,
        removedIds: json.removedIds ?? [],
        stats: json.stats ?? { kept: json.chapters.length, created: 0, removed: 0 },
        md,
        cursorDraftIndex: chapterIndexAtLine(draft, sourceRef.current?.getCursorLine() ?? 1),
      };
      toast.success(json.removedFigures ? `已保存，清理 ${json.removedFigures} 张未引用插图` : "已保存");
      onSavedRef.current(result);
      return result;
    } catch {
      toast.error("保存失败");
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function save(): Promise<DocSaveResult | null> {
    if (savingRef.current) return null;
    const md = sourceRef.current?.getValue() ?? mdRef.current;
    if (md === baselineMdRef.current) return null;
    const draft = parseDraft(md);
    if (draft.chapters.length === 0) {
      toast.error("至少需要一个 ## 章节");
      return null;
    }
    // 点保存即视为确认：删除章节及对应对话由 PUT 直接落库，不再二次弹窗
    return doSave(md, draft);
  }

  useEffect(() => {
    saveHandlerRef.current = save;
  });

  function insertFormula(tex: string, display: boolean) {
    sourceRef.current?.insert(display ? `$$\n${tex}\n$$` : `$${tex}$`, { block: display });
  }

  function insertImage(name: string) {
    const alt = name.replace(/\.[^.]+$/, "");
    sourceRef.current?.insert(figureMarkdown(name, alt), { block: true });
  }

  async function uploadFigure(file: File): Promise<{ id: number; name: string; ext: string } | null> {
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch(`/api/learn/courses/${courseId}/figures`, { method: "POST", body: fd });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        file?: { id: number; name: string; ext: string; size?: number };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.file) {
        toast.error(json?.error ?? "上传失败");
        return null;
      }
      const row: WorkbenchFile = {
        id: json.file.id,
        name: json.file.name,
        ext: json.file.ext,
        kind: "figure",
        size: json.file.size ?? 0,
        hasMapping: false,
        uploadedAt: new Date().toISOString(),
        generatedAt: null,
      };
      setUploadedFigures((prev) => (prev.some((f) => f.id === row.id) ? prev : [...prev, row]));
      return json.file;
    } catch {
      toast.error("上传失败");
      return null;
    }
  }

  useEffect(() => {
    onOutlineRef.current(parseDraft(initialMd));
    return () => {
      if (outlineTimer.current) window.clearTimeout(outlineTimer.current);
    };
    // 编辑态只挂载一次，初始内容由进入编辑时固定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!jump) return;
    sourceRef.current?.scrollToLine(jump.line, { smooth: jump.smooth });
  }, [jump]);

  useEffect(() => {
    if (mode !== "preview") return;
    // 直读编辑器（与上层 changeDocMode 同源），不被 onChange 防抖滞后
    const md = sourceRef.current?.getValue() ?? mdRef.current;
    if (previewCacheRef.current?.md === md) {
      setPreview(previewCacheRef.current.doc);
      onOutlineRef.current(previewCacheRef.current.doc);
      return;
    }
    const draft = parseDraft(md);
    previewCacheRef.current = { md, doc: draft };
    setPreview(draft);
    onOutlineRef.current(draft);
  }, [mode]);

  useEffect(() => {
    persistMemory();
  }, [mode, memoryKey]);

  useEffect(() => () => persistMemory(), []);

  useEffect(() => {
    apiRef.current = {
      save: () => saveHandlerRef.current(),
      // 编辑器可能还没挂载完；调用时再取，避免把 null 固化进 api
      getValue: () => sourceRef.current?.getValue() ?? mdRef.current,
      getVisibleLine: () => sourceRef.current?.getVisibleLine() ?? 1,
      discardMemory,
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveHandlerRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-neutral-150 px-2.5">
        <div className="flex items-center gap-0.5 rounded-md bg-neutral-100 p-0.5">
          <button type="button" className={segmentBtn(mode === "edit")} onClick={() => onModeChange("edit")}>
            源码
          </button>
          <button type="button" className={segmentBtn(mode === "preview")} onClick={() => onModeChange("preview")}>
            预览
          </button>
        </div>
        <div className="flex-1" />
        {mode === "edit" ? (
          <>
            <Popover
              summary={<Sigma className="size-4" />}
              summaryClass={iconBtn}
              title="插入公式"
              summaryAriaLabel="插入公式"
              align="right"
              portal
              panelClass="p-0"
            >
              {(close) => (
                <FormulaPanel
                  onInsert={(tex, display) => {
                    insertFormula(tex, display);
                    close();
                  }}
                />
              )}
            </Popover>
            <Tip label="插入图片">
              <button
                type="button"
                className={iconBtn}
                onClick={() => imageInputRef.current?.click()}
                aria-label="插入图片"
              >
                <ImagePlus className="size-4" />
              </button>
            </Tip>
            <input
              ref={imageInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.gif,.svg"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void uploadFigure(file).then((uploaded) => {
                  if (uploaded) insertImage(uploaded.name);
                });
              }}
            />
            <span aria-hidden className="mx-0.5 h-4 w-px bg-neutral-200" />
          </>
        ) : null}
        <Tip label={dirty ? "保存 (Ctrl+S)" : "已保存"}>
          <button
            type="button"
            className={cn(iconBtn, "relative")}
            disabled={!dirty || saving}
            onClick={() => void saveHandlerRef.current()}
            aria-label="保存"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {dirty && !saving ? <span className="absolute right-1 top-1 size-1.5 rounded-full bg-neutral-500" /> : null}
          </button>
        </Tip>
        <Tip label="退出编辑">
          <button type="button" className={iconBtn} onClick={onRequestDone} aria-label="退出编辑">
            <X className="size-4" />
          </button>
        </Tip>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          data-quote-source="chapter"
          className={cn("mx-auto h-full w-full max-w-[920px] px-5 sm:px-6", mode === "edit" ? "block" : "hidden")}
        >
          <MarkdownSourceEditor
            initialDoc={initialMd}
            initialLine={initialLine}
            apiRef={sourceRef}
            onChange={handleChange}
            onCursorLine={handleCursorLine}
            onPasteImage={(file) => {
              void uploadFigure(file).then((uploaded) => {
                if (uploaded) insertImage(uploaded.name);
              });
            }}
          />
        </div>
        {mode === "preview" ? (
          <div className="h-full">
            {preview ? (
              <DocView
                courseName={preview.title ?? courseName}
                intro={preview.intro}
                chapters={preview.chapters}
                figureMap={previewFigureMap}
                scrollTarget={scrollTarget}
                active={active}
                onVisibleChapter={onVisibleChapter}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
