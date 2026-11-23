import { toast as sonner } from "sonner";

/**
 * 全站 toast 统一出口：串行替换——
 * 已有卡先按 sonner 的退场动画淡出，等它完全消失后再让新卡淡入。
 * 连续触发时只保留最后一条，不会叠罗汉，也不会两张卡同时在场。
 * 每张卡用独立 id：复用固定 id 会让 sonner 原地更新，做不出完整的退场/入场。
 */
/** sonner 的退场卸载是 200ms；留一点余量再挂下一张 */
const EXIT_MS = 220;

type ToastOpts = Parameters<typeof sonner>[1];
type ToastMessage = Parameters<typeof sonner>[0];
type ToastKind = "message" | "success" | "error" | "warning" | "info" | "loading";

type PendingToast = { kind: ToastKind; message: ToastMessage; opts?: ToastOpts };

let phase: "idle" | "visible" | "exiting" = "idle";
let pending: PendingToast | null = null;
let exitTimer: number | null = null;
let generation = 0;
let idSeq = 0;
let currentId: string | null = null;

function clearExitTimer() {
  if (exitTimer != null) {
    window.clearTimeout(exitTimer);
    exitTimer = null;
  }
}

function fire({ kind, message, opts }: PendingToast) {
  phase = "visible";
  const my = ++generation;
  const id = `app-toast-${++idSeq}`;
  currentId = id;
  // 自然超时 / 手动关闭都会先进入退场；等 DOM 真正卸载后再允许下一张淡入
  const settle = () => {
    if (my !== generation || phase !== "visible") return;
    phase = "exiting";
    exitTimer = window.setTimeout(() => {
      exitTimer = null;
      flushPending();
    }, EXIT_MS);
  };
  const merged: ToastOpts = {
    ...opts,
    id,
    onDismiss: (t) => {
      opts?.onDismiss?.(t);
      settle();
    },
    onAutoClose: (t) => {
      opts?.onAutoClose?.(t);
      settle();
    },
  };
  switch (kind) {
    case "success":
      sonner.success(message, merged);
      break;
    case "error":
      sonner.error(message, merged);
      break;
    case "warning":
      sonner.warning(message, merged);
      break;
    case "info":
      sonner.info(message, merged);
      break;
    case "loading":
      sonner.loading(message, merged);
      break;
    default:
      sonner(message, merged);
  }
}

function flushPending() {
  const next = pending;
  pending = null;
  if (next) fire(next);
  else {
    phase = "idle";
    currentId = null;
  }
}

function enqueue(kind: ToastKind, message: ToastMessage, opts?: ToastOpts) {
  // 最新一条覆盖尚未上屏的旧请求
  pending = { kind, message, opts };
  if (phase === "idle") {
    clearExitTimer();
    flushPending();
    return;
  }
  if (phase === "exiting") return;
  phase = "exiting";
  if (currentId) sonner.dismiss(currentId);
  exitTimer = window.setTimeout(() => {
    exitTimer = null;
    flushPending();
  }, EXIT_MS);
}

export const toast = Object.assign(
  (message: ToastMessage, opts?: ToastOpts) => enqueue("message", message, opts),
  {
    success: (message: ToastMessage, opts?: ToastOpts) => enqueue("success", message, opts),
    error: (message: ToastMessage, opts?: ToastOpts) => enqueue("error", message, opts),
    warning: (message: ToastMessage, opts?: ToastOpts) => enqueue("warning", message, opts),
    info: (message: ToastMessage, opts?: ToastOpts) => enqueue("info", message, opts),
    loading: (message: ToastMessage, opts?: ToastOpts) => enqueue("loading", message, opts),
    /** 手动收卡（省略 id 即收全站唯一卡）；取消尚未上屏的排队卡 */
    dismiss: (id?: string | number) => {
      if (id != null) {
        sonner.dismiss(id);
        return;
      }
      clearExitTimer();
      pending = null;
      generation += 1;
      phase = "idle";
      if (currentId) sonner.dismiss(currentId);
      currentId = null;
    },
  },
);
