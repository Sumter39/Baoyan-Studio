import { toast as sonner } from "sonner";

/**
 * 全站 toast 统一出口：固定 id —— 同一时刻只有一张卡，
 * 新卡弹出时直接顶替还没收走的旧卡（sonner 同 id = 更新），不会叠罗汉。
 */
const APP_TOAST_ID = "app-toast";

type ToastOpts = Parameters<typeof sonner>[1];
type ToastMessage = Parameters<typeof sonner>[0];

const withId = (opts?: ToastOpts): ToastOpts => ({ id: APP_TOAST_ID, ...opts });

export const toast = Object.assign(
  (message: ToastMessage, opts?: ToastOpts) => sonner(message, withId(opts)),
  {
    success: (message: ToastMessage, opts?: ToastOpts) => sonner.success(message, withId(opts)),
    error: (message: ToastMessage, opts?: ToastOpts) => sonner.error(message, withId(opts)),
    warning: (message: ToastMessage, opts?: ToastOpts) => sonner.warning(message, withId(opts)),
    info: (message: ToastMessage, opts?: ToastOpts) => sonner.info(message, withId(opts)),
    loading: (message: ToastMessage, opts?: ToastOpts) => sonner.loading(message, withId(opts)),
    /** 手动收卡（省略 id 即收全站唯一卡） */
    dismiss: (id?: string | number) => sonner.dismiss(id ?? APP_TOAST_ID),
  },
);
