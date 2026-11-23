import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * 项目根 .env 的读取，dev 与生产包共用同一份文件、同一套解析。
 *
 * 「项目根」= 应用工作目录的上一级：dev 是仓库根（cwd = web/），生产包是提交根（cwd = app/）。
 * 取值优先级：环境变量 > .env；解析规则：# 注释、KEY=VALUE、值两侧可带引号。
 */

export const ENV_FILE = path.join(path.dirname(process.cwd()), ".env");

export const envFileExists = existsSync(ENV_FILE);

function parseEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

const fileEnv = envFileExists ? parseEnvFile(ENV_FILE) : {};

/** 取值：环境变量 > .env；都没有返回空串 */
export function readEnv(key: string): { value: string; from: "环境变量" | ".env" | "" } {
  const fromEnv = (process.env[key] ?? "").trim();
  if (fromEnv) return { value: fromEnv, from: "环境变量" };
  const fromFile = (fileEnv[key] ?? "").trim();
  if (fromFile) return { value: fromFile, from: ".env" };
  return { value: "", from: "" };
}
