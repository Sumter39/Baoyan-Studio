# 保研 Studio · 文档索引

> 把保研路上的一切沉淀成一份事实库：档案、材料、院校、导师、往来信，一个本地工作台全管。
> **本文只做两件事**：给出去哪找、定下不轻易改的大方向。字段以 `prisma/schema.prisma` 为准，界面细节以实现为准。
> 写文档的规矩见根目录 `AGENTS.md`。

## 文档组织

- **板块文档按功能拆分**：`docs/<板块>/README.md` 是板块入口（定位、数据模型、功能文档索引、待实现），`docs/<板块>/<功能>.md` 每份讲清一个功能的机制与关键不变量。新接手先读板块 README，再按要改的功能进对应文档。
- 跨板块主题放 `docs/` 根：构建与交付、风格规范、测试数据。

## 目录编排

- **按板块收拢**：只服务一个板块的组件/逻辑进 `web/src/features/<板块>/`；两个以上板块用的留公共层（`components/` 含 `ui/`、`lib/`、`hooks/`）。其中 **AI 对话的 agent 公共层**（`lib/ai/agent/` 帧协议 / 运行注册表 / 一轮生成骨架 + `components/chat/` 消息块件 + `hooks/use-chat-stream` 等客户端骨架）由 AI 文书与课程学习共用——改帧协议、停止通道、挂起机制只动公共层。`app/` 只剩路由壳（page/layout/route），API 路由按 Next 约定留在 `app/api/`。
- **目录名是板块英文译名**，两处与路由脱钩：AI 文书 `writer/`（路由 `/statement`）、课程学习 `courses/`（路由 `/learn`），对照见下表。
- **命名口径**：目录、文件名与代码标识符用板块译名（writer/courses）；路由 URL、API 端点、Prisma 模型名、磁盘 `uploads/learn/` 与 localStorage key 保留 statement/learn 历史词——这些是持久化数据与对外契约，改名等于数据迁移。

## 去哪找

| 板块 | 路由 | features/ | 文档（README + 功能文档） |
|---|---|---|---|
| [档案](./档案/README.md) | `/profile` | `profile/` | 表单 · 荣誉速览 |
| [材料库](./材料库/README.md) | `/materials` | `materials/` | 文件夹与文档组 · 派生管线 · 预览与下载 · 经历与奖励库 |
| [院校](./院校/README.md) | `/targets` | `targets/` | 总览与统计 · 申请日历 · 批次页 · 学校详情页 |
| [导师](./导师/README.md) | `/advisors` | `advisors/` | 导师库 · 邮箱同步 · 往来信 · 撰写与发送 · AI 来信分析 |
| [AI 文书](./AI文书/README.md) | `/statement` | `writer/` | 场景与会话 · 生成与事实锁 · 版本图谱 · 正文格式与导出 |
| [AI 中心](./AI中心/README.md) | `/ai/*` | `ai/` | 模型与指派 · 用量统计 |
| [课程学习](./课程学习/README.md) | `/learn` | `courses/` | 课程主页 + 全宽三栏 Agent 工作台（主页路径/知识卡/复习/自测/问答 + 课件阅读器）（Beta，单文档） |
| [构建与交付](./构建与交付.md) | — | — | 打包、瘦身、启动器、演示数据 |
| [风格规范](./风格规范.md) | — | — | 视觉、交互、文案、Tailwind v4 坑 |
| `测试数据.md` | — | — | 真实规模 / 名单 / 日期（本地私有，gitignore） |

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

**3. AI 只建议，不落库。** 生成结果必须经过校验（文书事实锁、导师来信分析的草稿确认面板），且由用户确认才写库。没接大模型的功能界面必须注明「本地模板拼装」，不许伪装成 AI。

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
| `StatementDoc` / `StatementCommit` | 文书会话 + 版本链 |
| `AdvisorMail` / `MailAccount` | 导师往来信 + 收件邮箱账号（授权码加密） |
| `AiProvider` / `AiModel` / `AiSetting` / `AiUsage` | 服务商 / 模型 / 功能指派 / 用量埋点 |

## 改代码前必须知道的三件事

- **渲染策略**：`cacheComponents` 开着，凡读库或按「今天」计算的页面，必须 `export const instant = false` **且** 组件开头 `await connection()`，否则 `next build` 会在预渲染期因 `new Date()` 失败。纯跳转走 `next.config.ts` 的 `redirects()`，别加 `instant`（会退化成 meta refresh）。
- **界面少文字**：说明性句子用 UI 元素（色条、pill、图标、计数徽标）表达，空态最多一行。院校页额外一条硬线：**永不显示「还差 N 份 / x/y / 进度条」**。
- **环境**：node 必须 24（`D:\Code_Software\nodejs\node.exe`）；`next build` 前先把旧 `.next` 改名挪进 `_trash/`，否则撞沙箱批量删除保护。细节见 [构建与交付](./构建与交付.md)。
