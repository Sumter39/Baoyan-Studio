"use client";

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  scrollPastEnd,
} from "@codemirror/view";
import { useEffect, useRef, type MutableRefObject } from "react";

export type SourceEditorApi = {
  getValue: () => string;
  getCursorLine: () => number;
  /** 视口顶部第一行：源码 / 预览 / 阅读之间交接位置用 */
  getVisibleLine: () => number;
  focus: () => void;
  insert: (text: string, opts?: { block?: boolean }) => void;
  /** smooth：索引跳转走滚动动画；模式切换的落位保持瞬时 */
  scrollToLine: (line: number, opts?: { smooth?: boolean }) => void;
};

// 只用中性色：行号、当前行、选区、搜索命中；不引入 VS Code 主题
const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "#fff", color: "#404040" },
  ".cm-scroller": {
    fontFamily: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    fontSize: "13px",
    lineHeight: "22px",
    overflow: "auto",
  },
  ".cm-content": { padding: "20px 0 96px", caretColor: "#171717" },
  ".cm-line": { padding: "0 10px" },
  ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "#c4c4c4", paddingLeft: "4px" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 2px", minWidth: "34px" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "#737373" },
  // 活动行不能画不透明底：选区层在内容之下，光标又在选区里，一旦当前行有底色，
  // 框选高亮就会被这条纹整个盖住（表现为「框选了但看不见」）
  ".cm-activeLine": { backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  // 选择器按 CM baseTheme 的长度写，否则 CM 默认的 #d7d4f0 以更高优先级压过这里
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, & > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "#dbeafe",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#171717" },
  ".cm-searchMatch": { backgroundColor: "#fef3c7", outline: "1px solid #fcd34d" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "#fde68a" },
  ".cm-panels": { backgroundColor: "#fff", color: "#404040" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid #e5e5e5" },
  ".cm-panel.cm-search": { padding: "6px 10px", fontSize: "12px" },
  ".cm-textfield": {
    border: "1px solid #e5e5e5",
    borderRadius: "6px",
    padding: "2px 6px",
    fontSize: "12px",
  },
  ".cm-button": {
    border: "1px solid #e5e5e5",
    borderRadius: "6px",
    background: "#fafafa",
    backgroundImage: "none",
    fontSize: "12px",
  },
  ".cm-tooltip": {
    border: "1px solid #e5e5e5",
    borderRadius: "8px",
    boxShadow: "0 8px 24px #00000014",
  },
});

export function MarkdownSourceEditor({
  initialDoc,
  initialLine = 1,
  apiRef,
  onChange,
  onCursorLine,
  onPasteImage,
}: {
  initialDoc: string;
  /** 进入编辑时落到当前阅读章所在行 */
  initialLine?: number;
  apiRef: MutableRefObject<SourceEditorApi | null>;
  onChange: (value: string) => void;
  onCursorLine: (line: number) => void;
  /** 剪贴板里是图片文件时（截图 / 复制的图）交给上层上传插入 */
  onPasteImage?: (file: File) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onCursorRef = useRef(onCursorLine);
  const onPasteImageRef = useRef(onPasteImage);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    onCursorRef.current = onCursorLine;
  }, [onCursorLine]);
  useEffect(() => {
    onPasteImageRef.current = onPasteImage;
  }, [onPasteImage]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // 防抖合并的内容上报：每键全文 toString 是 O(文档长度)，长文档打字会被拖慢；
    // 到期才把整份文档交给上层（dirty 比较 + 大纲解析都在那边）。save/预览切换直读 getValue，不受滞后影响
    let syncTimer: number | null = null;
    const flushSync = () => {
      if (syncTimer == null) return;
      syncTimer = null;
      onChangeRef.current(view.state.doc.toString());
    };

    const extensions: Extension[] = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      drawSelection(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      EditorView.lineWrapping,
      indentUnit.of("  "),
      markdown(),
      search({ top: true }),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
      theme,
      scrollPastEnd(),
      EditorView.contentAttributes.of({
        spellcheck: "false",
        autocapitalize: "off",
        "aria-label": "课程正文源码",
      }),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged && !update.selectionSet) return;
        if (update.docChanged && syncTimer == null) syncTimer = window.setTimeout(flushSync, 220);
        const line = update.state.doc.lineAt(update.state.selection.main.head).number;
        onCursorRef.current(line);
      }),
      // 按在已有选区里时先把选区塌缩到按点：否则 Chromium 会把该手势当「拖动选区文本」，
      // CM 让渡后框选就废了。塌缩后 CM 走普通框选路径，按哪里拖都能重新框选
      EditorView.domEventHandlers({
        mousedown: (event, view) => {
          if (event.button !== 0 || event.shiftKey) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos == null) return false;
          const { from, to } = view.state.selection.main;
          if (pos < from || pos > to) return false;
          view.dispatch({ selection: EditorSelection.cursor(pos) });
          return false;
        },
        dragstart: (event) => {
          event.preventDefault();
          return true;
        },
      }),
      // 剪贴板里是图片文件（截图 / 复制的图）就不按文本粘贴，交给上层上传后插入
      EditorView.domEventHandlers({
        paste: (event) => {
          const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
          if (!file) return false;
          event.preventDefault();
          onPasteImageRef.current?.(file);
          return true;
        },
      }),
    ];

    const view = new EditorView({
      parent: host,
      state: EditorState.create({ doc: initialDoc, extensions }),
    });

    // 索引落位后标题停在上边距下方，探查点要越过空行，否则会停在上一节
    const visibleLine = () => {
      const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 24);
      return view.state.doc.lineAt(block.from).number;
    };

    // 索引用滚动动画跳转；动画期间锁住滚动同步，避免高亮一路闪过去。用户主动滚动即取消动画
    let anim = 0;
    let scrollRaf = 0;
    let lockUntil = 0;
    const stopAnim = () => {
      if (anim) cancelAnimationFrame(anim);
      anim = 0;
      lockUntil = 0;
    };
    const animateTo = (target: number) => {
      const scroller = view.scrollDOM;
      stopAnim();
      const from = scroller.scrollTop;
      const dist = target - from;
      if (Math.abs(dist) < 2) {
        scroller.scrollTop = target;
        return;
      }
      const start = performance.now();
      const duration = Math.min(380, 150 + Math.abs(dist) * 0.1);
      lockUntil = start + duration + 60;
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        scroller.scrollTop = from + dist * eased;
        if (t < 1) anim = requestAnimationFrame(step);
        else {
          anim = 0;
          lockUntil = 0;
          onCursorRef.current(visibleLine());
        }
      };
      anim = requestAnimationFrame(step);
    };
    const onScroll = () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        if (performance.now() < lockUntil) return;
        onCursorRef.current(visibleLine());
      });
    };
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    view.scrollDOM.addEventListener("wheel", stopAnim, { passive: true });
    view.scrollDOM.addEventListener("pointerdown", stopAnim);

    apiRef.current = {
      getValue: () => view.state.doc.toString(),
      getCursorLine: () => view.state.doc.lineAt(view.state.selection.main.head).number,
      getVisibleLine: visibleLine,
      focus: () => view.focus(),
      insert: (text, opts) => {
        const { from, to } = view.state.selection.main;
        let insert = text;
        if (opts?.block) {
          const before = view.state.doc.sliceString(Math.max(0, from - 2), from);
          const after = view.state.doc.sliceString(to, Math.min(view.state.doc.length, to + 2));
          const lead = from === 0 || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
          const tail =
            to === view.state.doc.length || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
          insert = `${lead}${text}${tail}`;
        }
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      scrollToLine: (n, opts) => {
        const line = Math.max(1, Math.min(view.state.doc.lines, n));
        const info = view.state.doc.line(line);
        view.dispatch({ selection: { anchor: info.from } });
        view.focus();
        // lineBlock 坐标不含内容区上内边距，直接用 block.top 就能把标题落在 20px 余量处
        const top = Math.max(0, view.lineBlockAt(info.from).top);
        if (opts?.smooth) {
          animateTo(top);
        } else {
          stopAnim();
          view.scrollDOM.scrollTop = top;
          onCursorRef.current(line);
        }
      },
    };

    const raf = requestAnimationFrame(() => {
      apiRef.current?.scrollToLine(initialLine);
    });

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(anim);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      // 卸载前把未上报的输入交出去，否则最后的修改会丢
      flushSync();
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.scrollDOM.removeEventListener("wheel", stopAnim);
      view.scrollDOM.removeEventListener("pointerdown", stopAnim);
      if (apiRef.current) apiRef.current = null;
      view.destroy();
    };
    // 编辑器只在进入编辑态时挂载一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={hostRef} className="h-full w-full" />;
}
