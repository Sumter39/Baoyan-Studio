import { encodeSseFrame } from "@/features/writer/statement-stream";
import { getRun, subscribeRun } from "@/features/writer/statement-runs";

/** 观战直播通道（仿 ZCode session/subscribe）：SSE 推送生成帧。
 *  连接即订阅（先于取快照，订阅到发送之间广播的帧不丢——catchup 是绝对态，后到的增量叠加仍正确）；
 *  先发一帧 catchup（当前累积进度），之后实时转发 generate 路由广播的每一帧，逐字与发起方同步。 */
export async function GET(req: Request) {
  const docId = Number(new URL(req.url).searchParams.get("docId") ?? 0) || 0;
  if (!docId) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const push = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(encodeSseFrame(payload)));
        } catch {
          // 观战端断开：由 cancel 退订
        }
      };
      unsubscribe = subscribeRun(docId, (frame) => push(frame));
      const snap = getRun(docId);
      if (!snap) {
        push({ type: "gone" });
        unsubscribe?.();
        controller.close();
        return;
      }
      push({ type: "catchup", ...snap });
      if (snap.phase !== "running") {
        // 已是终态/parked：快照给完即收（客户端据此退出观战）
        unsubscribe?.();
        controller.close();
      }
    },
    cancel() {
      unsubscribe?.();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
