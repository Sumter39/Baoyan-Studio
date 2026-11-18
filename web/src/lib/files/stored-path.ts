import path from "node:path";

import { dataProfile } from "@/lib/data-profile";

/**
 * storedPath 的解析与生成。
 *
 * 这一列历史上有两代写法，必须都认：
 *   旧代  ../data/uploads/个人简历/xxx.pdf      —— 相对 process.cwd()
 *   新代  个人简历/xxx.pdf                       —— 相对上传根（推荐）
 *
 * 旧代里以 `../<任意数据目录>/uploads/` 开头的，剥掉前缀后按**当前** uploadRoot
 * 解析——这样同一份数据不管根目录叫什么（data / data_mock / fake / exp）都能读到
 * 自己那份文件，也让数据源切换后历史记录自动跟着走。
 *
 * 任何解析结果只要逃出 uploadRoot，一律视为非法（返回 null），调用方回 403。
 */

const LEGACY_RE = /^\.\.\/[^/]+\/uploads\//i;

export function resolveStored(storedPath: string | null | undefined): string | null {
  if (!storedPath) return null;
  const raw = storedPath.replace(/\\/g, "/").trim();
  if (!raw) return null;

  const uploadRoot = path.resolve(dataProfile.uploadRoot);
  let abs: string;

  if (path.isAbsolute(raw)) {
    abs = path.resolve(raw);
  } else if (LEGACY_RE.test(raw)) {
    abs = path.resolve(uploadRoot, raw.replace(LEGACY_RE, ""));
  } else if (raw.startsWith("..")) {
    abs = path.resolve(path.join(process.cwd(), raw));
  } else {
    abs = path.resolve(uploadRoot, raw);
  }

  const rel = path.relative(uploadRoot, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return abs;
}

/** 生成新代 storedPath：相对上传根的 key */
export function toStoredPath(abs: string): string {
  return path.relative(path.resolve(dataProfile.uploadRoot), abs).replace(/\\/g, "/");
}
