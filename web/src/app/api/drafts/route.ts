import { deleteDraft, getDraft, getDraftFileBlob, putDraft } from "@/features/writer/server/drafts";

/** 草稿接口（服务端本地专用库 data/drafts.db，与主库 app.db 隔离）：
 *  GET    ?key=…              → { ok, draft: { data, files: 元信息[] } | null }
 *  GET    ?key=…&file=1&ord=n → 附件二进制
 *  PUT    FormData(key, data=JSON, files=File[]) → 存草稿（附件按顺序落 BLOB）
 *  DELETE ?key=…              → 清草稿
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key");
  if (!key) return Response.json({ ok: false, error: "missing key" }, { status: 400 });

  if (url.searchParams.get("file") !== null) {
    const ord = Number(url.searchParams.get("ord") ?? 0) || 0;
    const f = getDraftFileBlob(key, ord);
    if (!f) return new Response("not found", { status: 404 });
    return new Response(new Uint8Array(f.blob), {
      headers: {
        "Content-Type": f.type || "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "Cache-Control": "no-store",
      },
    });
  }

  const draft = getDraft(key);
  return Response.json({ ok: true, draft }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: Request) {
  const fd = await req.formData().catch(() => null);
  if (!fd) return Response.json({ ok: false, error: "bad form" }, { status: 400 });
  const key = String(fd.get("key") ?? "");
  const dataRaw = fd.get("data");
  if (!key || typeof dataRaw !== "string") return Response.json({ ok: false, error: "missing key/data" }, { status: 400 });
  let data: unknown;
  try {
    data = JSON.parse(dataRaw);
  } catch {
    return Response.json({ ok: false, error: "bad data json" }, { status: 400 });
  }
  const files: { name: string; type: string; blob: Buffer }[] = [];
  for (const [, v] of fd.entries()) {
    if (typeof v === "object" && v !== null && "arrayBuffer" in v) {
      const f = v as File;
      files.push({ name: f.name, type: f.type || "application/octet-stream", blob: Buffer.from(await f.arrayBuffer()) });
    }
  }
  putDraft(key, data, files);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  if (!key) return Response.json({ ok: false, error: "missing key" }, { status: 400 });
  deleteDraft(key);
  return Response.json({ ok: true });
}
