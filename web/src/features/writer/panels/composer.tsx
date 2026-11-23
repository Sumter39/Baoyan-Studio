"use client";

import { type Ref, useImperativeHandle, useRef } from "react";
import {
  Composer as ChipComposer,
  IMAGE_EXTS,
  MAX_IMAGE_BYTES,
  MAX_UPLOAD_BYTES,
  type ComposerAttachment,
  type ComposerHandle,
  type ComposerImage,
  type SessionChip,
} from "@/components/chat/composer";
import { MaterialPicker } from "@/components/material-picker";
import { fileUrl, type Preview } from "@/components/preview/file-preview";
import { docPlain, docWords } from "@/lib/doc-html";
import { toast } from "@/lib/toast";
import type { MaterialFile } from "@/lib/materials";
import type { QuoteSelection } from "@/lib/ai/agent/types";

/**
 * writer 指令输入框：胶囊壳、附件卡片行、会话附件栏与引用面板在公共层 components/chat/composer，
 * 这里提供附件弹层（材料库选件 + 本地上传）与 quote 的正文口径折算。
 * 本地上传不落库（不进材料库、无持久化）：文档走 /api/ai/extract 只解析不落库回填正文（卡片转圈），
 * 图片先传 /api/ai/asset 落 chat-tmp 压缩资产再进图卡（随请求带给模型）。
 * 添加即持久：发送后进会话附件（引用计数接管存留）；附件栏 × 强制摘除走摘除接口。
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
  sessionChips,
  onRemoveSessionChip,
  onOpenSessionChip,
  composerRef: externalRef,
}: {
  files: MaterialFile[];
  disabled: boolean;
  /** 流式中：发送按钮变终止方块（ZCode 同款交互） */
  streaming?: boolean;
  onStop?: () => void;
  selections: QuoteSelection[];
  onSend: (instruction: string, attachments: ComposerAttachment[], quote: string | null, images: ComposerImage[]) => void;
  onRemoveSelection: (id: string) => void;
  onClearSelections: () => void;
  /** 会话附件常驻栏（随会话数据下发）；不传不渲染 */
  sessionChips?: SessionChip[];
  /** 附件栏 × 强制摘除 */
  onRemoveSessionChip?: (key: string) => void;
  /** 点 chip 预览的分派（scope 相关的 URL 拼装在调用方） */
  onOpenSessionChip?: (chip: SessionChip) => Preview | null | Promise<Preview | null>;
  /** 外部 ref（编辑重发回填附件卡用）：与内部 ref 合流到同一实例 */
  composerRef?: Ref<ComposerHandle>;
}) {
  const localRef = useRef<ComposerHandle>(null);
  // 外部 ref 委派到本地实例（编辑重发回填卡用）：useImperativeHandle 避免 ref 回调里改 prop
  useImperativeHandle(externalRef, () => localRef.current as ComposerHandle);

  const uploadFiles = (list: File[]) => {
    for (const f of list) {
      const ext = (f.name.split(".").pop() ?? "").toLowerCase();
      if (IMAGE_EXTS.has(ext)) {
        // 本地图片：先传 /api/ai/asset 落压缩资产再进图卡（与粘贴同款），证书照片也能喂给模型
        if (f.size > MAX_IMAGE_BYTES) {
          toast.error(`单张图片需小于 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB`);
          continue;
        }
        localRef.current?.insertCard({ name: f.name || "图片", ext, url: URL.createObjectURL(f), parsing: true, file: f });
        continue;
      }
      // 本地文档：blob URL 供预览，正文走 /api/ai/extract 只解析不落库（转圈完成才算加好）
      if (f.size > MAX_UPLOAD_BYTES) {
        toast.error(`单个文件需小于 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB`);
        continue;
      }
      const url = URL.createObjectURL(f);
      const uid = localRef.current?.insertCard({
        name: f.name,
        ext,
        size: f.size,
        url,
        extract: { kind: "file", file: f },
      });
      // 添卡被拒（超上限）时回收 blob URL，避免泄漏
      if (uid == null || uid < 0) URL.revokeObjectURL(url);
    }
  };

  return (
    <ChipComposer
      ref={localRef}
      className="mt-1.5"
      draftKey="composer"
      placeholder="输入修改意见或模板"
      disabled={disabled}
      streaming={streaming}
      onStop={onStop}
      selections={selections}
      selectionLabel={(s) => (s.para != null ? `第 ${s.para} 段` : s.context ? "摘录" : "整稿")}
      countWords={docWords}
      formatQuote={(list) => {
        // 引用注入：正文摘录带段落号（当前稿全文已在 prompt，无需邻段）；
        // 思考/邮件摘录附捕获时的就近窗口（±90 字），供模型理解位置周边
        if (!list.length) return null;
        const lines = list.map((s) => {
          const excerpt = `“${docPlain(s.text).replace(/\s+/g, " ")}”`;
          if (s.para != null) return `- 第 ${s.para} 段摘录：${excerpt}`;
          return s.context ? `- 摘录：${excerpt}\n  附近内容：…${s.context}…` : `- 摘录：${excerpt}`;
        });
        return ["用户从工作台划选的摘录（正文摘录的段落号与当前稿一致）：", ...lines].join("\n");
      }}
      onSend={onSend}
      onRemoveSelection={onRemoveSelection}
      onClearSelections={onClearSelections}
      sessionChips={sessionChips}
      onRemoveSessionChip={onRemoveSessionChip}
      onOpenSessionChip={onOpenSessionChip}
      sessionChipImageSrc={(chip) => (chip.sourceId != null ? fileUrl(chip.sourceId) : undefined)}
      menu={
        <>
          <MaterialPicker
            files={files}
            onPick={(f) =>
              localRef.current?.insertCard(
                IMAGE_EXTS.has(f.ext)
                  ? { id: f.id, name: f.name, ext: f.ext, size: f.size, url: fileUrl(f.id), key: `m${f.id}` }
                  : {
                      id: f.id,
                      name: f.name,
                      ext: f.ext,
                      size: f.size,
                      url: fileUrl(f.id),
                      key: `m${f.id}`,
                      extract: { kind: "id", source: "material", id: f.id },
                    },
              )
            }
            upload={{ onPick: (files) => uploadFiles(files) }}
          />
        </>
      }
    />
  );
}
