# 保研 Studio · 文档索引

> 把保研路上的一切沉淀成一份事实库：档案、材料、院校、导师、往来信，一个本地工作台全管。
> **本文只做两件事**：给出去哪找、定下不轻易改的大方向。具体字段、命令、逐条规则都在专题文档或代码里。
> 写文档的规矩见根目录 `AGENTS.md`。

## 去哪找

| 文档 | 管什么 | 什么时候看 |
|---|---|---|
| [档案](./档案/README.md) | `/profile` 的功能与构建思路 | 改基本盘、加字段 |
| [材料库](./材料库/README.md) | `/materials` 文件夹体系、上传与预览 | 改文件管线 |
| [院校](./院校/README.md) | `/targets` 投递进度、材料挂接、统计口径 | 改院校页 |
| [导师](./导师/README.md) | `/advisors` 三级聚合、套磁进度、往来信 | 改导师页或邮件同步 |
| [AI 文书](./AI文书/README.md) | `/statement` 生成流程、事实锁、版本 | 改文书 |
| [Agent 机制](./Agent机制/工具逆向调研.md) | ZCode/WorkBuddy 工具逆向结论，AI 文书 diff / 回退 / 思考流方案 | 给文书加 Agent 能力前 |
| [AI 中心](./AI中心/README.md) | `/ai` 模型与密钥管理、用量统计 | 改模型配置 |
| [课程学习](./课程学习/README.md) | `/learn` 占位页的收窄场景 | 做这个板块前 |
| [构建与交付](./构建与交付.md) | 打包、瘦身、启动器、演示数据 | 出安装包前 |
| [风格规范](./风格规范.md) | 视觉、交互、文案、Tailwind v4 坑 | 动界面之前 |
| `测试数据.md` | 真实规模 / 名单 / 日期（本地私有） | 核对真实数据 |

## 技术栈

| 层 | 选型 |
|---|---|
| 前后端 | Next.js 16 App Router（`web/`），server actions 在 `src/app/actions.ts` |
| UI | Tailwind 4 + shadcn/ui（Base UI 版）+ lucide-react，dub 风格浅色主题 |
| 数据库 | Prisma 7 + SQLite，adapter-better-sqlite3 |
| 文件 | 本体落 `<数据目录>/uploads/`，库里只存相对路径 |
| 区划 | `china-division`（籍贯省 / 市 / 县级联） |

## 三条架构主线

**1. 单一事实源，一个目录装完所有用户数据。** `<数据目录>/` 下就是 `app.db` + `uploads/` + `.mail-secret` 三件套，整目录拷走即完成迁移。换哪套数据只改根 `.env` 的一行 `DATA_DIR`（`web/src/lib/data-profile.ts` 是唯一解析入口，`stored-path.ts` 统一处理新旧两代 `storedPath`）。

**2. 一律不兜底。** 缺 `DATA_DIR`、目录不存在、路径格式不对，全部启动即抛错，不猜、不自动 `mkdir`、不给默认值。宁可开不起来，也不要静默用错库。

**3. AI 只建议，不落库。** 生成结果必须经过「事实锁」校验（只允许引用档案里带可核验指标的条目），且由用户确认才写库。没接大模型的功能界面必须注明「本地模板拼装」，不许伪装成 AI。

## 数据模型

全部在 `web/prisma/schema.prisma`，**字段以 schema 为准**，这里只记谁管什么：

| 模型 | 一句话 |
|---|---|
| `Profile` / `Education` | 人级事实（申请表共用）+ 教育经历 |
| `Experience` | 经历事实库（科研 / 竞赛 / 项目 / 荣誉），带可核验指标 |
| `Material` | 材料库文件（按 category 归档） |
| `Target` / `TargetMajor` | 一次投递 = 一所学校；下面挂多个报考专业 |
| `TargetFile` | 院校附件，`majorId` 为空即校级 |
| `Advisor` | 套磁导师，学校 / 学院是文本分组键（不建实体表） |

## 板块与路由

| 板块 | 路由 | 状态 |
|---|---|---|
| 档案 | `/profile` | 已实现 |
| 材料库 | `/materials` | 已实现 |
| 院校 | `/targets`、`/targets/{camp,pre,jiu,other}`、`/targets/[id]` | 已实现 |
| 导师 | `/advisors` | 已实现 |
| AI 文书 | `/statement` | 已实现（LLM 流式生成） |
| AI 中心 | `/ai` | 已实现（模型管理 + 用量） |
| 课程学习 | `/learn` | 占位（Beta） |

侧栏是 80px 图标轨 + 240px 分区抽屉；未实现的入口挂浅蓝 `Beta` 徽标。新板块优先用真路由，不要用 query 传视图状态。

## 改代码前必须知道的三件事

- **渲染策略**：`cacheComponents` 开着，凡读库或按「今天」计算的页面，必须 `export const instant = false` **且** 组件开头 `await connection()`，否则 `next build` 会在预渲染期因 `new Date()` 失败。纯跳转走 `next.config.ts` 的 `redirects()`，别加 `instant`（会退化成 meta refresh）。
- **界面少文字**：说明性句子用 UI 元素（色条、pill、图标、计数徽标）表达，空态最多一行。院校页额外一条硬线：**永不显示「还差 N 份 / x/y / 进度条」**。
- **环境**：node 必须 24（`D:\Code_Software\nodejs\node.exe`）；`next build` 前先把旧 `.next` 改名挪进 `_trash/`，否则撞沙箱批量删除保护。细节见 [构建与交付](./构建与交付.md)。
