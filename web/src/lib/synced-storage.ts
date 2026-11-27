/**
 * 跨浏览器持久化的前端偏好：localStorage 仍是同步缓存（各模块读法不变），
 * 写入 write-through 到服务端 AppSetting 表（/api/settings），应用启动拉一次全量回填。
 * 前缀命中 PERSIST_PREFIXES 的 key 才参与同步；导航位置记忆、多标签互让等本机状态不迁。
 */

const PERSIST_PREFIXES = [
  "courseware-sort:",
  "courseware-custom:",
  "courseware-manage-columns:",
  "course-home-ui-v1",
  "learn-tabs-",
  "learn-nav-",
  "statement-scene",
  "statement-doc-",
  "statement-interview-",
  "advisors-ai-draft-picked",
  "ai-tools-view",
];
// 排版（三栏比例/收起态）不参与跨浏览器同步：它是设备/窗口相关状态，
// 窄窗口的自动收起态和比例会污染宽窗口，两边互写导致刷新后竖条位置乱跳
const LOCAL_ONLY = new Set(["statement-workbench-layout", "courses-workbench-layout"]);

const isPersistKey = (key: string) => !LOCAL_ONLY.has(key) && PERSIST_PREFIXES.some((p) => key === p || key.startsWith(p));

/** 本次会话已发出、尚未完成的 PUT：pull 回填时跳过，防请求期间读到的旧值盖掉新写入 */
const pending = new Set<string>();

/** 持久化写入的唯一入口：value 空串 = 删除；同步写 localStorage，异步 PUT 服务端 */
export function putSetting(key: string, value: string) {
  try {
    if (value === "") localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // 隐私模式写不进缓存就只走服务端
  }
  if (!isPersistKey(key)) return;
  pending.add(key);
  void fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  })
    .catch(() => {
      // 服务端不可达时退化为纯 localStorage，下次写入再试
    })
    .finally(() => pending.delete(key));
}

/** 启动时拉全量：回填 localStorage 缓存并派发 StorageEvent 唤醒各模块缓存；本地有而服务端没有的 key 顺手推上去（存量迁移） */
export async function pullSettings() {
  try {
    const res = await fetch("/api/settings");
    if (!res.ok) return;
    const data = (await res.json()) as { ok: boolean; settings: Record<string, string> };
    if (!data?.ok) return;
    for (const [key, value] of Object.entries(data.settings)) {
      // 服务端可能残留已撤回迁移的 key：只回填当前仍参与同步的
      if (!isPersistKey(key) || pending.has(key)) continue;
      if (localStorage.getItem(key) !== value) {
        localStorage.setItem(key, value);
        // 各模块监听 storage 事件清缓存重读；本标签页合成事件同 StorageEvent 接口
        window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
      }
    }
    const serverKeys = new Set(Object.keys(data.settings));
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && isPersistKey(key) && !serverKeys.has(key) && !pending.has(key)) {
        putSetting(key, localStorage.getItem(key) ?? "");
      }
    }
  } catch {
    // 服务端不可达时退化为纯 localStorage
  }
}
