"use client";

import { Tip } from "@/components/ui/tooltip";
import { type ReactNode, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Loader2, Paperclip, Quote, Send, Square, X } from "lucide-react";
import { AttDocCard, AttImageThumb } from "@/components/chat/att-cards";
import { FilePreview, previewForFile, type Preview } from "@/components/preview/file-preview";
import { toast } from "@/lib/toast";
import { type QuoteSelection } from "@/lib/ai/agent/types";
import { type SessionAttachmentView } from "@/lib/ai/session-attachments-shared";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft-store";
import { cn } from "@/lib/utils";

/** 对外能力：外部菜单（材料/课件选件）往卡片区添卡；patchCard 回填解析结果；getCards 读卡（编辑重发回填后组装载荷） */
export type ComposerHandle = {
  /** 返回卡片的 uid（上限已满返回 -1） */
  insertCard: (card: ComposerCard) => number;
  patchCard: (uid: number, patch: Partial<ComposerCard>) => void;
  removeCardByUid: (uid: number) => void;
  /** 当前卡片（编辑重发回填附件卡后组装载荷用） */
  getCards: () => ComposerCard[];
  focus: () => void;
};

/** 卡片解析指示：插入后由组件后台调 /api/ai/extract（只解析不落库），转完卡片才算加好 */
export type CardExtract = { kind: "file"; file: File } | { kind: "id"; source: "material" | "courseware"; id: number };

/** 指令卡：文件卡（材料库/课件/本地上传，带 id 进 attachments 载荷）与图片卡（chat-tmp 资产随请求带给模型） */
export type ComposerCard = {
  /** 文件 id（材料库或课件表）：随 attachments 下发；粘贴图与本地上传图没有 */
  id?: number;
  name: string;
  /** 扩展名（小写、不带点）：文档卡类型图标与预览分派用 */
  ext: string;
  /** 文件字节大小：文档卡的「PDF · 1.05 MB」行 */
  size?: number;
  /** 文件卡内容 URL（材料库 /api/files/file、课件 /api/learn/files 由调用方拼好；本地上传为内存 blob:）：缩略图与预览共用 */
  url?: string;
  /** 图片卡的 chat-tmp 资产相对路径：随请求带给模型（不再传 base64） */
  assetPath?: string;
  /** 会话附件条目 key（m<库内 id> / a<资产 hash> / h<文本 hash>）：随载荷下发，编辑重发按 key 续引用 */
  key?: string;
  /** 图片卡的 data URL（asset 端点返回的压缩版）：只供卡片缩略图与当轮预览兜底 */
  dataUrl?: string;
  /** 解析指示（文档卡）：插入即后台提取正文 */
  extract?: CardExtract;
  /** 提取出的正文：随 attachments 载荷下发 */
  text?: string;
  /** 提取中 / 资产上传中（图标位转圈，期间发送禁用） */
  parsing?: boolean;
  /** 提取失败（红字副行，不进载荷，可移除重试） */
  failed?: boolean;
  /** 提取不到文字（扫描件）：卡片正常可用，载荷不带 text，服务端按名称引用 */
  empty?: boolean;
  /** 待上传的图片原文件（acceptImages 插入时携带；uploadImage 完成后不清理，Card 移除即随卡片丢弃） */
  file?: File;
  /** 组件内自增 id（insertCard 回填）：patchCard/removeCardByUid 按 it 定位 */
  uid?: number;
};

/** attachments 载荷形状（writer/course 两链路同形）：key 是会话附件条目标识，text/empty 是解析结果；
 *  图片资产走 assetPath（不再传 base64），库内图片只带 id 由服务端读盘 */
export type ComposerAttachment = {
  id?: number;
  name: string;
  ext: string;
  key?: string;
  text?: string;
  empty?: boolean;
  /** 文件字节大小：进会话条目，气泡与附件卡副行「EXT 大小」用 */
  size?: number;
};

export const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "svg", "avif"]);
/** 拒收的图片格式：HEIC/AVIF 压缩端点解不了（VL 也读不了），SVG 矢量图 VL 读不了 */
const REJECTED_IMAGE_EXTS: Record<string, string> = {
  heic: "HEIC 图片请转 JPG/PNG 后再添加",
  avif: "AVIF 图片请转 JPG/PNG 后再添加",
  svg: "SVG 矢量图请转 PNG 后再添加",
};
const isImageCard = (c: ComposerCard) => !!c.assetPath || !!c.dataUrl || IMAGE_EXTS.has(c.ext);

/** 图片载荷：chat-tmp 资产相对路径（服务端读盘转多模态），气泡缩略图与历史回放都走 asset GET URL */
export type ComposerImage = { name: string; ext: string; assetPath: string; key: string };

/** 单条指令的附件口径：图片走会话级阈值压缩（无单轮张数上限）；附件卡（文档）≤4 个；本地上传文档单文件 ≤20MB */
export const MAX_ATTACHMENTS = 4;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** 会话附件栏的条目（服务端 attachments JSON 的视图，随会话数据下发；× 强制摘除；assetPath/sourceId 供点击预览） */
export type SessionChip = SessionAttachmentView;

/** chat-tmp 资产的展示 URL（气泡缩略图 / 历史回放显图 / 回填卡缩略图共用） */
export const assetUrl = (assetPath: string) => `/api/ai/asset?path=${encodeURIComponent(assetPath)}`;

/**
 * 对话指令输入框（公共层，writer 与课程学习同用）：ChatGPT 同款白色胶囊外壳，
 * contenteditable 富文本；附件以「卡片」挂在输入行上方（DeepSeek 同布局）——
 * 文件卡来自材料库/课件选件与本地上传（带 extract 指示的插入即在后台调 /api/ai/extract，
 * DeepSeek 同款：图标位转圈，解析完成才算加好，期间发送禁用；失败标红不进载荷），
 * 粘贴/拖入/本地上传的截图先传 /api/ai/asset 落 chat-tmp 压缩资产再进图卡（缩略图=压缩版）；
 * 图片/文档添加后即持久进会话附件（引用计数接管存留，编辑重发回填卡续引用）。
 * 附件弹层内容由 menu 插槽提供（外壳、动画与开关在本组件）；引用面板、草稿写透、终止方块同壳。
 */
export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  {
    menu,
    placeholder,
    draftKey,
    className,
    disabled,
    streaming = false,
    onStop,
    selections,
    selectionLabel,
    countWords,
    formatQuote,
    onSend,
    onRemoveSelection,
    onClearSelections,
    sessionChips,
    onRemoveSessionChip,
    onOpenSessionChip,
    sessionChipImageSrc,
  },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  /** 本条指令带的卡片（文件卡/图卡；发送后清空） */
  const [cards, setCards] = useState<ComposerCard[]>([]);
  const cardsRef = useRef<ComposerCard[]>([]);
  const uidSeq = useRef(0);
  /** 点开的卡片预览（公共文件预览弹窗） */
  const [preview, setPreview] = useState<Preview | null>(null);
  // 指令草稿（草稿库，传 draftKey 才启用）：整段 HTML 防抖写透，挂载时恢复
  const draftTimer = useRef(0);

  /** 统一改卡入口：ref 镜像供 insertCard 的上限/去重同步判断（setState 函数式里不能掺副作用） */
  const updateCards = (updater: (cur: ComposerCard[]) => ComposerCard[]) => {
    cardsRef.current = updater(cardsRef.current);
    setCards(cardsRef.current);
  };

  const patchCard = (uid: number, patch: Partial<ComposerCard>) => {
    updateCards((cur) => cur.map((c) => (c.uid === uid ? { ...c, ...patch } : c)));
  };

  const removeCardByUid = (uid: number) => {
    const card = cardsRef.current.find((c) => c.uid === uid);
    if (card?.url?.startsWith("blob:")) URL.revokeObjectURL(card.url);
    updateCards((cur) => cur.filter((c) => c.uid !== uid));
  };

  /** 后台提取正文（/api/ai/extract 只解析不落库）：完成 patch 回填；失败标红可移除；
   *  扫描件记 empty（卡片照常可用，发送后服务端按名称引用）；key 由端点按提取文本算好回传 */
  const runExtract = async (uid: number, extract: CardExtract, name: string) => {
    try {
      let res: Response;
      if (extract.kind === "file") {
        const fd = new FormData();
        fd.append("file", extract.file);
        res = await fetch("/api/ai/extract", { method: "POST", body: fd });
      } else {
        res = await fetch("/api/ai/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: extract.source, id: extract.id }),
        });
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        text?: string;
        truncated?: boolean;
        empty?: boolean;
        key?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "附件解析失败");
      patchCard(uid, {
        parsing: false,
        failed: false,
        text: data.text ?? "",
        empty: data.empty === true,
        key: data.key,
      });
      if (data.empty) toast.error(`「${name}」提取不到文字（可能是扫描件），将按文件名引用`);
    } catch (e) {
      patchCard(uid, { parsing: false, failed: true });
      toast.error(e instanceof Error ? e.message : "附件解析失败");
    }
  };

  /** 图片资产上传（/api/ai/asset 压缩落 chat-tmp）：完成 patch 回填 assetPath/压缩版缩略图 */
  const uploadImage = async (uid: number, file: File, name: string) => {
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/ai/asset", { method: "POST", body: fd });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        path?: string;
        url?: string;
        key?: string;
        dataUrl?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.path || !data.key) throw new Error(data?.error ?? "图片上传失败");
      patchCard(uid, { parsing: false, failed: false, assetPath: data.path, key: data.key, dataUrl: data.dataUrl });
    } catch (e) {
      patchCard(uid, { parsing: false, failed: true });
      toast.error(e instanceof Error ? e.message : `「${name}」上传失败`);
    }
  };

  useImperativeHandle(ref, () => ({
    insertCard,
    patchCard,
    removeCardByUid,
    getCards: () => cardsRef.current,
    focus: () => innerRef.current?.focus(),
  }));

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!draftKey) return;
      const d = await loadDraft<{ html?: string }>(draftKey);
      if (!alive || !d?.data?.html?.trim()) return;
      innerRef.current!.innerHTML = d.data.html;
      sync();
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 点外面关附件弹层
  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuOpen]);

  const sync = () => {
    const el = innerRef.current;
    // 只剩空壳（br/空 div）时清掉内容让占位符回来
    if (el && el.textContent === "") el.innerHTML = "";
    setHasContent(!!el && el.textContent !== "");
    if (!draftKey) return;
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      const html = innerRef.current?.innerHTML ?? "";
      if (html.trim()) void saveDraft(draftKey, { html });
      else void clearDraft(draftKey);
    }, 400);
  };

  /** 添卡：同图/同库内文件/同 key 去重，附件卡超上限 toast 拒绝；带 extract 的卡片插入即后台解析（转圈） */
  const insertCard = (raw: ComposerCard): number => {
    if (raw.dataUrl && cardsRef.current.some((c) => c.dataUrl === raw.dataUrl)) return -1;
    if (raw.id != null && cardsRef.current.some((c) => c.id === raw.id)) return -1;
    if (raw.key && cardsRef.current.some((c) => c.key === raw.key)) return -1;
    if (!isImageCard(raw) && cardsRef.current.filter((c) => !isImageCard(c)).length >= MAX_ATTACHMENTS) {
      toast.error(`一条指令最多带 ${MAX_ATTACHMENTS} 个附件`);
      setMenuOpen(false);
      return -1;
    }
    const uid = ++uidSeq.current;
    const pending = !!raw.extract || (!!raw.file && raw.parsing === true);
    const card: ComposerCard = { ...raw, uid, parsing: pending };
    updateCards((cur) => [...cur, card]);
    setMenuOpen(false);
    if (card.extract) void runExtract(uid, card.extract, card.name);
    else if (card.file && card.parsing) void uploadImage(uid, card.file, card.name);
    return uid;
  };

  /** 收下粘贴/拖入的图片：先传 /api/ai/asset 落 chat-tmp 压缩资产再进图卡（拒收格式 toast，同图去重） */
  const acceptImages = (list: File[]) => {
    const imgs = list.filter(
      (f) => f.type.startsWith("image/") || IMAGE_EXTS.has((f.name.split(".").pop() ?? "").toLowerCase()),
    );
    if (!imgs.length) return;
    for (const f of imgs) {
      const ext = (f.name.split(".").pop() ?? "").toLowerCase();
      if (REJECTED_IMAGE_EXTS[ext]) {
        toast.error(REJECTED_IMAGE_EXTS[ext]);
        continue;
      }
      if (f.size > MAX_IMAGE_BYTES) {
        toast.error(`单张图片需小于 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB`);
        continue;
      }
      insertCard({ name: f.name || "图片", ext, url: URL.createObjectURL(f), parsing: true, file: f });
    }
  };

  /** 移除卡片：内存 blob URL（本地上传）一并释放 */
  const removeCard = (c: ComposerCard) => {
    if (c.uid != null) removeCardByUid(c.uid);
  };

  /** 卡 → 预览对象：文档卡按扩展名分派；图片卡预览走原文件（blob:/库内直链），压缩版 dataUrl 只作缩略图兜底 */
  const previewOf = (c: ComposerCard): Preview => {
    if (isImageCard(c)) return { kind: "image", name: c.name, src: c.url ?? c.dataUrl! };
    return previewForFile(c.name, c.ext, c.id!, c.url);
  };

  /** 点卡片开预览：服务端文件卡先确认在盘（丢失提示而不是白屏）；图片卡与内存 blob 直接看 */
  const openCard = async (c: ComposerCard) => {
    if (isImageCard(c)) {
      if (c.url || c.dataUrl) setPreview({ kind: "image", name: c.name, src: c.url ?? c.dataUrl! });
      return;
    }
    if (!c.url) return;
    if (!c.url.startsWith("blob:")) {
      try {
        const res = await fetch(c.url, { method: "HEAD" });
        if (!res.ok) {
          toast.error("文件已丢失，无法预览");
          return;
        }
      } catch {
        toast.error("无法访问文件");
        return;
      }
    }
    setPreview(previewOf(c));
  };

  /** 点会话附件 chip 开预览：chat-tmp 图直接看压缩资产；其余交给调用方分派（库内件走文件接口、
   *  本地件原件不落库走正文快照）；已清除的条目没有文件可看 */
  const openChip = async (chip: SessionChip) => {
    if (chip.cleared) return;
    if (chip.kind === "image" && chip.assetPath) {
      setPreview({ kind: "image", name: chip.name, src: assetUrl(chip.assetPath) });
      return;
    }
    if (!onOpenSessionChip) return;
    const p = await onOpenSessionChip(chip);
    if (p) setPreview(p);
  };

  /** DOM → 指令文本（纯文本，附件已在卡片上不进正文） */
  const serialize = () => {
    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
      if (node instanceof HTMLElement) {
        if (node.tagName === "BR") return "\n";
        return Array.from(node.childNodes).map(walk).join("");
      }
      return "";
    };
    const el = innerRef.current;
    return el ? walk(el).trim() : "";
  };

  const send = () => {
    if (disabled) return;
    const el = innerRef.current;
    if (!el) return;
    // 有卡还在解析：转完才算加好，不允许半截发送（DeepSeek 同款约束）
    if (cardsRef.current.some((c) => c.parsing)) return;
    const instruction = serialize();
    const sendableCards = cardsRef.current.filter((c) => !c.failed);
    // 纯图/纯附件轮次放开：有正文或有可用卡就能发（模型自然响应或追问）
    if (!instruction && !sendableCards.length) return;
    // 文档卡（含库内图片卡）进 attachments；贴图/本地上传图带 assetPath 走 images（不再传 base64）
    const attachments: ComposerAttachment[] = sendableCards
      .filter((c) => !c.assetPath)
      .map((c) => ({
        ...(c.id != null ? { id: c.id } : {}),
        name: c.name,
        ext: c.ext,
        ...(c.key ? { key: c.key } : {}),
        ...(c.text ? { text: c.text } : {}),
        ...(c.empty ? { empty: true } : {}),
        ...(c.size != null ? { size: c.size } : {}),
      }));
    const images: ComposerImage[] = sendableCards
      .filter((c) => c.assetPath && c.key)
      .map((c) => ({ name: c.name, ext: c.ext, assetPath: c.assetPath!, key: c.key! }));
    const quote = formatQuote ? formatQuote(selections) : null;
    onSend(instruction, attachments, quote, images);
    onClearSelections();
    for (const c of cardsRef.current) if (c.url?.startsWith("blob:")) URL.revokeObjectURL(c.url);
    updateCards(() => []);
    el.innerHTML = "";
    setHasContent(false);
    if (draftKey) {
      window.clearTimeout(draftTimer.current);
      void clearDraft(draftKey);
    }
    el.focus();
  };

  const labelOf = (s: QuoteSelection) => (selectionLabel ? selectionLabel(s) : s.label);
  const wordsOf = (t: string) => (countWords ? countWords(t) : t.length);
  const hasParsing = cards.some((c) => c.parsing);
  const canSend = !!cards.length || hasContent;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      {menu && menuOpen ? (
        <div className="absolute bottom-full left-0 z-50 mb-1">
          {/* 动态宽度：随最长文件名伸缩（对齐导师面板材料库弹层），超上限行内截断 + tooltip 兜底；overflow-hidden 保住圆角不被白底子项盖发白 */}
          <div
            className="w-max min-w-72 max-w-[440px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-lg"
            style={{ animation: "picker-in 160ms ease-out" }}
          >
            {menu}
          </div>
        </div>
      ) : null}

      {/* ChatGPT 同款白色胶囊外壳：会话附件栏、卡片行、引用面板与输入行同住一个壳，1px 4% 环影、聚焦加深；图片可直接拖进来 */}
      <div
        className="rounded-[24px] bg-white px-2 py-2 shadow-[0_0_0_1px_rgba(0,0,0,0.04),0_4px_16px_rgba(0,0,0,0.04)] transition-shadow focus-within:shadow-[0_0_0_1px_rgba(0,0,0,0.10),0_4px_16px_rgba(0,0,0,0.05)]"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          // 无条件拦默认（防拖文件触发浏览器跳转打开）；图片才收，其他文件忽略
          e.preventDefault();
          const files = Array.from(e.dataTransfer?.files ?? []);
          if (files.some((f) => f.type.startsWith("image/"))) acceptImages(files);
        }}
      >
        {/* 会话附件常驻栏（跨轮可见的存留条目）：DeepSeek 同款图片/文档分家——图片=方形真图缩略图，
            文档=宽卡两行（文件名 + 类型·大小）；点条目开预览，× 强制摘除（清空的条目同样可摘） */}
        {sessionChips?.length ? (
          <div className="mb-1.5 flex flex-wrap items-start gap-1.5">
            {sessionChips.map((chip) => {
              const imgSrc =
                chip.kind === "image" && !chip.cleared
                  ? chip.assetPath
                    ? assetUrl(chip.assetPath)
                    : sessionChipImageSrc?.(chip)
                  : undefined;
              if (imgSrc) {
                return (
                  <AttImageThumb
                    key={chip.key}
                    src={imgSrc}
                    alt={chip.name}
                    onClick={() => void openChip(chip)}
                    onRemove={onRemoveSessionChip ? () => onRemoveSessionChip(chip.key) : undefined}
                  />
                );
              }
              return (
                <AttDocCard
                  key={chip.key}
                  name={chip.name}
                  ext={chip.ext}
                  size={chip.size}
                  dimmed={chip.cleared}
                  meta={chip.cleared ? "已清除" : undefined}
                  onClick={() => void openChip(chip)}
                  onRemove={onRemoveSessionChip ? () => onRemoveSessionChip(chip.key) : undefined}
                />
              );
            })}
          </div>
        ) : null}
        {/* 指令卡行（DeepSeek 同布局：输入行上方，左对齐可换行）：图片=方形真图缩略图，
            文档=宽卡两行（解析中图标位转圈，失败红字）；常显 × 移除，点卡开预览 */}
        {cards.length ? (
          <div className="mb-1.5 flex flex-wrap items-start gap-1.5">
            {cards.map((c) =>
              isImageCard(c) ? (
                <AttImageThumb
                  key={c.assetPath ?? c.dataUrl ?? c.url}
                  src={c.dataUrl ?? c.url ?? ""}
                  alt={c.name}
                  busy={c.parsing}
                  onClick={() => void openCard(c)}
                  onRemove={() => removeCard(c)}
                />
              ) : (
                <AttDocCard
                  key={`f${c.uid}`}
                  name={c.name}
                  ext={c.ext}
                  size={c.size}
                  icon={
                    c.parsing ? <Loader2 size={22} className="shrink-0 animate-spin text-neutral-400" /> : undefined
                  }
                  meta={
                    c.parsing ? (
                      "解析中…"
                    ) : c.failed ? (
                      <span className="text-red-500">解析失败，移除后重新添加</span>
                    ) : undefined
                  }
                  onClick={() => void openCard(c)}
                  onRemove={() => removeCard(c)}
                />
              ),
            )}
          </div>
        ) : null}
        {/* 引用列表（可多选）：随下一条指令完整注入，发送后自动清空；限高内滚防无限增高 */}
        {selections.length ? (
          <div className="mb-1.5 min-w-0 rounded-xl bg-blue-50/70 px-2 py-1.5 text-[12px] text-blue-700">
            <div className="flex items-center gap-1.5">
              <Quote size={12} className="shrink-0" />
              <span className="font-medium">对话引用（{selections.length}）</span>
              <span className="ml-auto shrink-0 tabular-nums text-blue-500/80">
                {selections.reduce((n, s) => n + wordsOf(s.text), 0)} 字
              </span>
              <Tip label="清空">
                <button
                  onClick={() => onClearSelections()}
                  className="shrink-0 rounded p-0.5 text-blue-400 transition-colors hover:bg-blue-100 hover:text-blue-700"
                >
                  <X size={12} />
                </button>
              </Tip>
            </div>
            <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
              {selections.map((s) => (
                <Tip key={s.id} label={s.label}>
                  <div
                    key={s.id}
                    className="group/ref flex min-w-0 items-center gap-1.5 rounded-md bg-white/70 py-0.5 pl-1.5 pr-0.5"
                  >
                    <span className="shrink-0 rounded bg-blue-100/80 px-1 text-[10px] leading-4 text-blue-600">
                      {labelOf(s)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-blue-700/80">
                      {s.text.replace(/\s+/g, " ")}
                    </span>
                    <Tip label="移除">
                      <button
                        onClick={() => onRemoveSelection(s.id)}
                        className="shrink-0 rounded p-0.5 text-blue-400 opacity-0 transition-opacity hover:bg-blue-100 hover:text-blue-700 group-hover/ref:opacity-100"
                      >
                        <X size={11} />
                      </button>
                    </Tip>
                  </div>
                </Tip>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex items-end gap-1">
          {menu ? (
            <button
              type="button"
              onClick={() => setMenuOpen((m) => !m)}
              disabled={disabled}
              aria-label="附件"
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors",
                menuOpen ? "bg-black/5 text-neutral-700" : "text-neutral-500 hover:bg-black/5 hover:text-neutral-700",
                disabled && "cursor-default text-neutral-300",
              )}
            >
              <Paperclip size={16} />
            </button>
          ) : null}
          <div
            ref={innerRef}
            contentEditable={!disabled}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            data-chip-composer
            data-placeholder={placeholder}
            onInput={sync}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            onPaste={(e) => {
              // 截图粘贴（无文字只带图）收进图卡；外来文本只收纯文字，防止带进杂样式
              const text = e.clipboardData?.getData("text/plain") ?? "";
              const imgFiles = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
              if (imgFiles.length && !text) {
                e.preventDefault();
                acceptImages(imgFiles);
                return;
              }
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
              aria-label="停止生成"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-700"
            >
              <Square size={12} className="fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={disabled || (!canSend && !hasParsing) || hasParsing}
              aria-label={hasParsing ? "附件解析中" : "发送"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-700 disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400"
            >
              <Send size={16} />
            </button>
          )}
        </div>
      </div>

      {/* 点开的卡片预览（材料库同款文件预览弹窗） */}
      <FilePreview preview={preview} onClose={() => setPreview(null)} />
    </div>
  );
});

type ComposerProps = {
  /** 附件弹层内容（外壳/动画/开关在组件内；不传则不渲染回形针） */
  menu?: ReactNode;
  placeholder: string;
  /** 指令草稿写透的草稿库 key；不传则不做草稿持久化 */
  draftKey?: string;
  className?: string;
  disabled: boolean;
  /** 流式中：发送按钮变终止方块（ZCode 同款交互） */
  streaming?: boolean;
  onStop?: () => void;
  selections: QuoteSelection[];
  /** 引用行的徽标文案；默认用摘录自带的 label */
  selectionLabel?: (s: QuoteSelection) => string;
  /** 引用面板的字数口径；默认按字符数 */
  countWords?: (text: string) => number;
  /** 发送时把摘录折算成注入文本；返回 null 表示不带引用 */
  formatQuote?: (selections: QuoteSelection[]) => string | null;
  onSend: (
    instruction: string,
    /** 文件卡清单：材料库/课件带 id，本地上传带 key；ext 供服务端分派，text/empty 是解析结果 */
    attachments: ComposerAttachment[],
    quote: string | null,
    /** 图片卡（chat-tmp 资产）：随请求带给模型，气泡里渲染缩略图 */
    images: ComposerImage[],
  ) => void;
  onRemoveSelection: (id: string) => void;
  onClearSelections: () => void;
  /** 会话附件常驻栏（跨轮可见的存留条目，随会话数据下发）；不传不渲染 */
  sessionChips?: SessionChip[];
  /** 附件栏 × 强制摘除（调摘除接口并同步清单）；不传只展示 */
  onRemoveSessionChip?: (key: string) => void;
  /** 点 chip 预览的分派（库内件走文件接口、本地件走正文快照端点，由调用方按 scope 拼）；不传文档 chip 不可点 */
  onOpenSessionChip?: (chip: SessionChip) => Preview | null | Promise<Preview | null>;
  /** 会话附件栏库内图片的缩略图 URL（scope 相关：writer=材料库文件接口）；不传库内图片退化为文档卡式 */
  sessionChipImageSrc?: (chip: SessionChip) => string | undefined;
};
