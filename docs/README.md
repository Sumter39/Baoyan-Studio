# 保研 Studio · 文档索引

> 本地优先的保研工作台：档案、材料、院校、导师、AI 文书与课程学习共用一套事实库。
> 第一次接手先读[快速开始](快速开始.md)，再按任务进入对应文档。字段以 `prisma/schema.prisma` 为准。

## 快速入口

| 主题 | 文档 |
|---|---|
| 环境、安装、开发命令 | [快速开始](快速开始.md) |
| 目录、路由、API 与状态边界 | [架构与代码导航](架构与代码导航.md) |
| 数据库、文件、草稿、偏好、存档与删除 | [数据与存储](数据与存储.md) |
| AI 流协议、运行、停止、挂起与工具 | [AI 运行时](AI运行时.md) |
| 视觉、布局、组件、交互与文案 | [风格规范](风格规范/README.md) |
| 构建、打包、启动器与验收 | [构建与交付](构建与交付/README.md) |

## 板块索引

| 板块 | 路由 | 入口 | 功能范围 |
|---|---|---|---|
| [档案](档案/README.md) | `/profile` | `features/profile/` | 档案表单、教育/家庭/经历表、自动保存、锚点导航、荣誉速览 |
| [材料库](材料库/README.md) | `/materials`、`/experience`、`/awards` | `features/materials/` | 文件夹、文档组、上传替换、派生、预览、拖拽、经历库、奖励库 |
| [院校](院校/README.md) | `/targets/*` | `features/targets/` | 总览统计、申请日历、批次、学校详情、专业与附件 |
| [导师](导师/README.md) | `/advisors` | `features/advisors/` | 导师库、邮箱同步、往来信、撰写发送、AI 来信分析 |
| [AI 文书](AI文书/README.md) | `/statement` | `features/writer/` | 五场景工作台、参数素材、会话草稿、生成落库、事实锁、附件、编辑、版本与导出 |
| [AI 中心](AI中心/README.md) | `/ai/*` | `features/ai/` | 服务商模型、功能指派、工具、提示词、附件解析、用量统计、消耗明细、统一存档 |
| [课程学习](课程学习/README.md) | `/learn`、`/learn/[id]` | `features/courses/` | 课程主页、三栏工作台、章节编辑、对话、题集练习、复习问答、课件生成与管理 |

`writer/` 对应历史路由 `/statement`，`courses/` 对应 `/learn`；Prisma 模型、API、磁盘目录与 localStorage key 中的历史词是对外契约，不随目录改名。

## 三条架构主线

1. **单一事实源。** 用户数据集中在 `DATA_DIR`：主库、上传文件、草稿库与邮箱密钥；整套目录迁移，不拆搬数据库。
2. **不猜、不兜底。** 缺数据配置、目录不存在或路径非法直接报错；宁可启动失败，也不静默读错库。
3. **服务端拥有 AI 运行与持久化。** 客户端只订阅流与快照；停止、挂起、提交和落库由服务端协调，AI 结果按功能边界校验或确认。

## 技术栈

| 层 | 选型 |
|---|---|
| Web | Next.js 16 App Router、React 19、TypeScript |
| UI | Tailwind v4、Base UI/shadcn、lucide-react |
| 数据 | Prisma 7、SQLite、driver adapter |
| AI | AI SDK、OpenAI-compatible provider、SSE |
| 文件 | 上传目录存本体，数据库存相对 key |
| 交付 | standalone + 内置 Node + Go 启动器 |

## 不能破的约定

- 动态页面遵循 `instant = false` + `await connection()`；纯跳转走 Next redirects。
- 文件解析不能逃出上传根；附件删除要检查共享引用。
- 存档不是删除；存档内容的永久删除必须覆盖数据库、JSON 快照与磁盘资产，其他父级删除的磁盘边界见数据专题。
- UI 改动用真实浏览器验收；类型检查与测试不能替代功能验收。
- 代码与文档同一次变更同步；不记录真实数据、本机路径、密码或 API Key。

## 私有数据

`docs/测试数据.md` 记录真实规模、名单、来源与日期，已 gitignore，不属于公共上手文档。
