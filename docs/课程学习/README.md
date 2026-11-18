# 课程学习（/learn）

> 场景：把一份复习资料（MD）拆成章节来学，课件原文（PDF/PPTX）随手对照，章节边读边问。**已接数据库**：课程 / 章节 / 课件 / 对话记录落 SQLite，前后端同链路。2026-11-19 第五轮重构：左栏三组（章节 / 题集 / 课件）+ 中区浏览器式标签页 + 右侧章节辅助对话，替代此前的四场景演示工作台。

## 页面结构

- `/learn` 课程主页：课程卡片（章数 / 课件数 / 更新日期）+「上传复习资料」入口。一个 `.md` 文件建课：`#` 一级标题做课程名，`##` 二级标题切章（严格按 MD 格式，代码围栏里的 `#` 不算），随行上传的图片按文件名登记为 MD 插图。
- `/learn/[id]` 课程工作台，全宽三栏（AI 文书同款壳，页头隐藏）：
  - **左栏**（248px，可收成 48px 窄条）三组导航：
    - **章节**：MD 解析出的章（序号 chip + 标题），点击开成标签页；
    - **题集**：练习 / 错题 / 收藏三行（占位，设计定稿后接入）；
    - **课件**：原始课件列表（PDF/PPTX）+ 底部「上传课件」入口（多选）。
  - **中区**：浏览器式标签页。标签 = 章节 / 课件 / 题集三种；跨会话记忆（`learn-tabs-<courseId>`，激活态一起记）；中键关闭单个；右侧 ⌄ 菜单「关闭其他标签 / 关闭所有标签」；切标签不卸载内容（PDF 滚动位置保留）。课件 PDF 走浏览器原生预览（iframe `/api/learn/files/<id>`），PPTX 浏览器渲染不了只给下载；题集是占位页。
  - **右栏**（400px）：章节辅助对话（NeoRead 式内容+对话并排）。上下文锁定当前章——只在章节标签下出现，课件标签下让位给内容。回答基于本章资料（系统提示带全文），真实流式（`learn-chat` 功能指派的模型），Markdown + LaTeX 公式渲染；历史按章落库，刷新不丢。
- `/learn/board` 已删除；四场景（主页/知识卡/自测/问答）演示版已被本轮结构替代，场景文件全删。

## 数据模型（prisma）

- `LearnCourse`：name / md（复习资料全文）/ 级联 chapters、files、messages。
- `LearnChapter`：title / order / content（章正文原样保存，### / #### 留在正文里渲染）。
- `LearnFile`：name / ext / size / storedPath（`learn/<courseId>/<ts>_<name>`，存上传根下）/ kind = `courseware`（原始课件）| `figure`（MD 引用的插图）。
- `LearnChatMessage`：按 chapterId 隔离的对话记录，服务端在流结束/中断时落库。

## API（`/api/learn/`）

- `POST courses`：multipart 多文件，一个 `.md` 建课 + 图片登记为插图；`DELETE courses/[id]`：删课清级联 + 磁盘文件。
- `POST courses/[id]/files`：上传课件（白名单 pdf/pptx，≤100MB）；`GET / DELETE files/[id]`：读文件（正文 iframe / MD 插图共用）与删除。
- `POST chat`：`{chapterId, message}` → 纯文本流（textStream）；取最近 12 条做上下文，用户消息先落库、回复在流结束后落库，用量记 `learn-chat` 功能。

## 渲染件

- `learn-md.ts`：MD → 章节（`parseChapters` / `parseMdTitle`），代码围栏内的标题不切。
- `md-view.tsx`：自写 Markdown 渲染（标题 / 段落 / 列表 / 表格 / 代码块 / 图片 / 分隔线）+ KaTeX 公式（`$...$`、`$$...$$`、`\(...\)`、`\[...\]` 都认——模型两种风格都会输出）；插图按文件名（figureMap）对到 `/api/learn/files/<id>`，没传图渲染成占位条。
- `agent-ui.tsx`：BotAvatar + ThinkingOrbs（对话头像与等待态）。
- 对话走 `/api/learn/chat` 的 ReadableStream 逐字渲染，流式中断落已生成部分并提示重试。

## 跳转与记忆

- 栏 2 = 课程主页 + 最近课程（根布局从数据库下发 `learnCourses`），工作台内部导航就在课程左栏，不再有 `?scene=` 深链。
- 标签页记忆 key `learn-tabs-<courseId>`：**变更动作里同步写 ls**（挂载 effect 持久化在 StrictMode 双挂载下会用过期 state 覆盖记忆，已踩）；恢复时校验章节 / 课件仍存在，坏数据回落第一章。

## 待实现

- ⬜ 题集三功能：练习（做题时自动生成）、错题（答错自动入）、收藏（手动）——表与交互待设计定稿；掌握度由自测结果驱动（不做间隔重复）。
- ⬜ 课件 → 复习 MD 的转换链路（现在 MD 是现成资料，接库解析后由模型整编）。
- ⬜ 课件 PDF 抽文字与图片（PyMuPDF，带页码出处），问答检索跨「章节资料 + 课件原文」。
- ⬜ 对话多轮流式的思考过程展示（复用 AI 文书 ThoughtBlock）；对话可存为章节补充笔记。
