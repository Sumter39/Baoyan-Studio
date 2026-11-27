/**
 * 三栏布局的设备级 cookie 快照：localStorage 要等 React 挂载后才能读，SSR 拿不到，
 * 刷新首帧只能画默认布局、hydrate 后跳到记忆布局（可见跳变）。
 * cookie 随请求自动上行，服务端据此首帧直出上次布局（像素为写入时的渲染口径，SSR 无容器实测宽直接用快照）。
 * 排版仍不参与服务端跨设备同步（synced-storage 的 LOCAL_ONLY 理由成立）：cookie 本来就只在本机浏览器，无跨设备污染。
 */
export const PANE_LAYOUT_COOKIE_KEY = "statement-workbench-layout";

/** SSR 直出用的布局快照：比例 + 写入时的像素口径 */
export type PaneLayoutSnapshot = {
  sessions: number;
  chat: number;
  sessionsCollapsed: boolean;
  chatCollapsed: boolean;
  sessionsPx: number;
  chatPx: number;
};

export function serializePaneLayout(s: PaneLayoutSnapshot): string {
  return JSON.stringify(s);
}

/** 服务端解析 cookie（Next 的 cookies().get 返回原始编码值）；缺失或非法返回 undefined（回退默认布局） */
export function parsePaneLayoutCookie(raw: string | undefined | null): PaneLayoutSnapshot | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as Partial<PaneLayoutSnapshot>;
    if (typeof v.sessions !== "number" || typeof v.chat !== "number") return undefined;
    return {
      sessions: v.sessions,
      chat: v.chat,
      sessionsCollapsed: v.sessionsCollapsed === true,
      chatCollapsed: v.chatCollapsed === true,
      sessionsPx: typeof v.sessionsPx === "number" && v.sessionsPx > 0 ? v.sessionsPx : 0,
      chatPx: typeof v.chatPx === "number" && v.chatPx > 0 ? v.chatPx : 0,
    };
  } catch {
    return undefined;
  }
}
