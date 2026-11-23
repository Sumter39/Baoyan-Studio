import { docKey } from "@/lib/ai/session-attachments";
import { extractText, isExtractableExt, readStoredFile } from "@/lib/ai/extract";

/** 本地上传单文件上限（与 composer 前端上限一致） */
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** 附件正文提取（只解析不落库）：本地文件走 multipart（不写盘、不进任何表），
 *  库内选件走 JSON {source, id}（服务端按 id 查 storedPath 读盘，不信客户端路径）。
 *  返回 {ok, text, truncated, empty}；解析失败/不支持给明确错误文案，不静默。 */
export async function POST(req: Request) {
  const contentType = req.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return Response.json({ ok: false, error: "缺少文件" }, { status: 400 });
      if (file.size > MAX_UPLOAD_BYTES) {
        return Response.json({ ok: false, error: "单个文件需小于 20 MB" }, { status: 400 });
      }
      const ext = (file.name.split(".").pop() ?? "").toLowerCase();
      if (!isExtractableExt(ext)) {
        return Response.json(
          { ok: false, error: ext ? `${ext.toUpperCase()} 文件暂不支持提取文字` : "无法识别文件类型" },
          { status: 400 },
        );
      }
      const result = await extractText(Buffer.from(await file.arrayBuffer()), ext);
      // key：会话附件条目标识（本地件按提取文本 hash，空文本兜底 名|ext）——composer 卡片随身携带，发送时随载荷回传
      return Response.json({ ok: true, ...result, key: docKey({ name: file.name, ext, text: result.text }) });
    }

    const body = (await req.json().catch(() => null)) as { source?: string; id?: number } | null;
    const source = body?.source === "material" || body?.source === "courseware" ? body.source : null;
    const id = Number(body?.id);
    if (!source || !Number.isInteger(id) || id <= 0) {
      return Response.json({ ok: false, error: "参数缺失" }, { status: 400 });
    }
    const file = await readStoredFile(source, id);
    if (!file) return Response.json({ ok: false, error: "文件不存在或已丢失" }, { status: 404 });
    if (!isExtractableExt(file.ext)) {
      return Response.json({ ok: false, error: `${file.ext.toUpperCase()} 文件暂不支持提取文字` }, { status: 400 });
    }
    const result = await extractText(file.buf, file.ext);
    return Response.json({ ok: true, ...result, key: docKey({ id, name: file.name, ext: file.ext, text: result.text }) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "文件解析失败" }, { status: 500 });
  }
}
