import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * 数据源配置：项目根（或提交根）的 .env。
 *
 *   DATA_DIR="data"          ← 主开关：写目录本身，换一套只改这一行
 *                              相对路径以本文件所在目录为基准，也支持绝对路径
 *
 * 三件套在该目录下派生（固定文件名，所以通常不用管）：
 *   <DATA_DIR>/app.db   <DATA_DIR>/uploads/   <DATA_DIR>/.mail-secret
 *
 * 需要拆开时可以单独覆盖，三项均可选，写了就用写的、按同一基准解析：
 *   APP_DB_URL="file:data/app.db"
 *   APP_UPLOAD_DIR="data/uploads"
 *   APP_SECRET_FILE="data/.mail-secret"
 *
 * 没有任何默认值兜底：DATA_DIR 不写就直接报错，目录不存在也报错，绝不猜、绝不自动创建。
 */

export type DataMode = "real" | "mock" | "custom";

const CWD = process.cwd();
const PARENT = path.dirname(CWD);
const ENV_FILE = path.join(PARENT, ".env");

const OVERRIDES = ["APP_DB_URL", "APP_UPLOAD_DIR", "APP_SECRET_FILE"] as const;
type OverrideKey = (typeof OVERRIDES)[number];

const toPosix = (p: string) => p.replace(/\\/g, "/");

/** 相对 cwd 的显示路径；跨盘时退回绝对形式 */
function display(abs: string): string {
  const rel = path.relative(CWD, abs);
  if (!rel || /^[a-zA-Z]:/.test(rel)) return toPosix(abs);
  return toPosix(rel);
}

/** 解析 .env：支持 # 注释、空行、KEY=VALUE、值两侧的引号 */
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

/** 相对路径以 .env 所在目录为基准；绝对路径原样 */
function resolveUnderParent(value: string): string {
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(PARENT, value);
}

const envFileExists = existsSync(ENV_FILE);
const fileEnv = envFileExists ? parseEnvFile(ENV_FILE) : {};

/** 取值：环境变量 > .env；都没有返回空串 */
function read(key: string): { value: string; from: "环境变量" | ".env" | "" } {
  const fromEnv = (process.env[key] ?? "").trim();
  if (fromEnv) return { value: fromEnv, from: "环境变量" };
  const fromFile = (fileEnv[key] ?? "").trim();
  if (fromFile) return { value: fromFile, from: ".env" };
  return { value: "", from: "" };
}

// ── DATA_DIR 必填，不兜底 ────────────────────────────────────────────
const dataDirEntry = read("DATA_DIR");
if (!dataDirEntry.value) {
  throw new Error(
    [
      `数据源未配置：缺少 DATA_DIR（${ENV_FILE}）`,
      "",
      "在 .env 里写一行就行，值是数据目录本身：",
      "",
      '  DATA_DIR="data"          # 相对本文件所在目录',
      '  DATA_DIR="data_mock"     # 换一套只改这一个词',
      '  DATA_DIR="D:/tmp/exp"    # 绝对路径也支持',
      "",
      "三件套（app.db / uploads / .mail-secret）会自动在该目录下派生，不用手写。",
      "这里不做任何默认值兜底，缺配置就停下，避免读错库或写错目录。",
    ].join("\n"),
  );
}

const dataRoot = resolveUnderParent(dataDirEntry.value);

// ── 三项可选覆盖：写了就用，没写就在 DATA_DIR 下派生 ─────────────────
const override: Record<OverrideKey, string> = {
  APP_DB_URL: read("APP_DB_URL").value,
  APP_UPLOAD_DIR: read("APP_UPLOAD_DIR").value,
  APP_SECRET_FILE: read("APP_SECRET_FILE").value,
};

if (override.APP_DB_URL && !/^file:/i.test(override.APP_DB_URL)) {
  throw new Error(
    `APP_DB_URL 必须以 file: 开头（当前值 "${override.APP_DB_URL}"），例如 file:data/app.db`,
  );
}

const dbFile = override.APP_DB_URL
  ? resolveUnderParent(override.APP_DB_URL.replace(/^file:/i, ""))
  : path.join(dataRoot, "app.db");
const uploadRoot = override.APP_UPLOAD_DIR
  ? resolveUnderParent(override.APP_UPLOAD_DIR)
  : path.join(dataRoot, "uploads");
const secretFile = override.APP_SECRET_FILE
  ? resolveUnderParent(override.APP_SECRET_FILE)
  : path.join(dataRoot, ".mail-secret");

// ── 目录必须真的存在：不 mkdir、不兜底 ───────────────────────────────
const badDirs = [dataRoot, uploadRoot].filter((d) => !existsSync(d));
if (badDirs.length) {
  throw new Error(
    [
      "数据目录不存在，已停止启动（不会自动创建）：",
      ...badDirs.map((d) => `  ${d}`),
      "",
      `请检查 ${ENV_FILE} 里的 DATA_DIR 写法，或先手动创建该目录。`,
    ].join("\n"),
  );
}

const dbExists = existsSync(dbFile);
const secretExists = existsSync(secretFile);

// ── 模式只用于界面徽标，不参与任何路径计算 ───────────────────────────
const REAL_ROOT = path.resolve(PARENT, "data");
const isReal = path.resolve(dataRoot) === REAL_ROOT;
const looksDemo = /(^|[-_.])(mock|demo|fake|test|示例|假)/.test(
  path.basename(dataRoot).toLowerCase(),
);
const mode: DataMode = isReal ? "real" : looksDemo ? "mock" : "custom";

/** Prisma 的 file: URL 相对 cwd 解析，与运行时保持一致 */
function toFileUrl(abs: string): string {
  const rel = path.relative(CWD, abs);
  const p = /^[a-zA-Z]:/.test(rel) ? abs : rel;
  return `file:${toPosix(p)}`;
}

const sources = [
  `DATA_DIR=${dataDirEntry.from}`,
  ...OVERRIDES.filter((k) => override[k]).map((k) => `${k}=${read(k).from}`),
];

export const dataProfile = {
  mode,
  isDemo: mode === "mock",
  isReal,
  label: mode === "real" ? "真实数据" : mode === "mock" ? "演示数据" : "自定义数据",
  envFile: ENV_FILE,
  envFileRel: display(ENV_FILE),
  envFileExists,
  dataDirSpec: dataDirEntry.value,
  source: sources.join("  "),
  root: dataRoot,
  rootRel: display(dataRoot),
  dbFile,
  dbFileRel: display(dbFile),
  dbExists,
  dbUrl: toFileUrl(dbFile),
  uploadRoot,
  uploadRootRel: display(uploadRoot),
  secretFile,
  secretFileRel: display(secretFile),
  secretExists,
} as const;

/** 启动横幅：dev 打在终端，生产包打在 server.log */
export function printDataProfileBanner() {
  const g = globalThis as unknown as { __dataProfilePrinted?: boolean };
  if (g.__dataProfilePrinted) return;
  g.__dataProfilePrinted = true;
  const lines = [
    `[data] ${dataProfile.label} (${dataProfile.mode})  DATA_DIR=${dataProfile.dataDirSpec}`,
    `[data] 配置 ${dataProfile.envFileRel}  ${dataProfile.source}`,
    `[data] db ${dataProfile.dbFileRel}`,
    `[data] uploads ${dataProfile.uploadRootRel}`,
    `[data] secret ${dataProfile.secretFileRel}`,
  ];
  if (!dataProfile.dbExists) {
    lines.push("[data] 注意 库文件不存在，将新建空库");
  }
  if (!dataProfile.secretExists) {
    lines.push("[data] 注意 密钥文件不存在，首次写入邮箱授权码时会生成");
  }
  console.log(lines.join("\n"));
}

printDataProfileBanner();
