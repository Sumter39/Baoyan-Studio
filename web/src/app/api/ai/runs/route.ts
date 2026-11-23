import { getRun, listRuns, stopRun } from "@/lib/ai/agent/runs";

/** 运行注册表查询（仿 ZCode session/read），key 由各功能自定（writer:<docId> / course:<chapterId>）：
 *  GET ?key=X → 该会话的运行快照（无活跃运行返回 active:false，观战端据此收尾）
 *  GET        → 全部活跃运行清单（观战端轮询「我的会话是否正在生成」） */
export async function GET(req: Request) {
  const key = (new URL(req.url).searchParams.get("key") ?? "").trim();
  if (!key) return Response.json({ ok: true, runs: listRuns() }, { headers: { "Cache-Control": "no-store" } });
  const run = getRun(key);
  return Response.json({ ok: true, active: !!run, run }, { headers: { "Cache-Control": "no-store" } });
}

/** 显式停止（仿 ZCode session/stop）：断开连接不终止生成，这是唯一的服务端停止通道 */
export async function POST(req: Request) {
  const key = (new URL(req.url).searchParams.get("key") ?? "").trim();
  if (!key) return Response.json({ ok: false, error: "bad key" }, { status: 400 });
  const ok = stopRun(key);
  return Response.json(ok ? { ok: true } : { ok: false, error: "没有正在进行的生成" }, { status: ok ? 200 : 404 });
}
