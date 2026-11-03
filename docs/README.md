# 保研 Studio · 架构与板块文档

> 主文档：技术栈、存储架构、全局机制。各板块（按左侧栏分区）的功能清单见子文档。
> 视觉、交互、文案与文档写作规范见 [风格规范](./风格规范.md)；产品定位与赛题策略见 [开发方案](./开发方案/开发方案.md)。

## 文档组织

- `docs/<板块>/README.md` 是板块唯一入口；独立主题超过 ~100 行再拆平级文档（如 `院校/日历.md`），并在板块 README 链接。
- **板块 README 只写构建思路与功能**；真实数据情况（规模、名单、来源、日期）统一记在 `docs/测试数据.md`（本地私有，已被 `.gitignore` 忽略，不上传）。
- 新增 / 移动 / 删除文档必须同步更新所属板块 README 与本索引，不留孤儿文档。
- 协作规则（简化原则、修改同步、环境要点）见项目根目录 `AGENTS.md`。

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 + 后端 | Next.js 16 App Router（`web/`），server actions（`src/app/actions.ts`） |
| UI | Tailwind 4 + shadcn/ui（Base UI 版）+ lucide-react，dub 风格浅色主题 |
| 数据库 | Prisma 7 + SQLite（`data/app.db`，adapter-better-sqlite3） |
| 文件存储 | `data/uploads/`，数据库只存相对路径；密钥/库/文件全在 `data/` 一个目录，备份即拷贝它 |
| 区划数据 | `china-division`（籍贯省/市/县级联） |

## 存储架构

### 数据模型（`web/prisma/schema.prisma`）

| 模型 | 职责 | 关键字段 |
|---|---|---|
| Profile | 人级事实（申请表共用） | 姓名/性别/民族/出生年月/籍贯/政治面貌/联系方式/学校/学院/专业/学历/入学与毕业年份/GPA/排名/CET/雅思托福GRE/简介/标签 |
| Education | 教育经历（含跨专业记录） | school / major / period / note |
| Experience | 经历事实库（科研/竞赛/项目/荣誉） | type / title / role / org / period / tech / **metrics（可核验指标）** / evidence |
| Material | 材料文件 | category（对应文件夹）/ school / name / path / ext / size / storedPath |
| Target | 目标院校（一次投递：批次 + 阶段 + 三个日期 + 校级材料） | school / channel / status / applyAt / examAt / resultAt / materials / sortOrder |
| TargetMajor | 报考专业（学院 / 专业 / 学位 / 备注） | college / majorName / majorCode / degreeType / note / sortOrder |
| TargetFile | 附件（校级或专业级） | majorId(null=校级) / docKey / name / ext / size / storedPath / sortOrder |
| Advisor | 套磁导师（学校/学院为文本分组键，按三级聚合） | school / college / name / title / field / email / homepage / recruiting / stage / rating / firstAt / lastAt / note |

### 数据流

```
保研资料归档（一次性收编） ──▶ data/uploads + data/app.db
data/uploads/ ◀── 上传（Uploader，≤50MB，按 accept 过滤） ──▶ Material.storedPath
```

### 用户数据目录（`data/`，整目录备份/迁移即拷走它）

```
data/
├─ app.db         SQLite（全部结构化数据 + 邮件正文纯文本）
├─ .mail-secret   授权码 / AI Key 的 AES-256-GCM 密钥
└─ uploads/       文件本体：材料库分类 / _targets 院校材料 / advisor-mail 邮件附件
```

已整目录 ignore（根 `.gitignore` 的 `data/`），不进版本库。库里 `storedPath` 一律是 `web/` 运行目录的相对路径（`../data/uploads/...`）。`DATABASE_URL` / `UPLOAD_DIR` / `MAIL_SECRET_FILE`（`web/.env`）均按运行目录解析（默认 `file:../data/app.db`、`../data/uploads`、`../data/.mail-secret`）；`prisma db push` 等命令也从 `web/` 跑，路径口径一致。

### 目录结构

```
docs/            索引（本文档）+ 各板块子文件夹（README 入口）+ 风格规范 + 开发方案（赛题参考）
web/src/app/     路由：/ 档案 /materials /targets /advisors /statement /learn
web/src/components/  侧栏（app-sidebar/app-rail/nav-panel/icons）、FolderView、Uploader 等
dub-partners/    UI 设计基准（partners.dub.co/programs 本地复刻，勿改）
```

## 全局机制

- **页头与对话栏钉住**：滚动容器是布局内层的 `overflow-y-auto` div（窗口本体不滚）。`SiteHeader` sticky top-0 常驻顶部（bg 随断点 neutral-100/白）；导师页右栏对话面板 `sticky top-[94px]`（= 页头 65 + 工具行 29 的自然偏移，两值必须同步改）+ `h-[calc(100vh-110px)]`，滚动页面时面板相对视口不动、底边恒留 16px 缝，左列表正常滚。
- **dev 路由预热**：dev server 按需编译页面，首次启动后点击各页会等编译；DevRouteWarmer 组件（挂根布局，仅 dev 生效）在首屏渲染完的空闲时段静默请求全部路由，让编译提前完成，首次点击即秒开。

- **侧栏**：80px 图标轨（悬停触发一次性图标动画）+ 240px 分区抽屉；分区切换抽屉从左滑入；无抽屉分区（根路径已重定向到档案）收成纯图标轨。未实现功能用浅蓝 `Beta` 徽标，点击跳演示页。
  - **左上角「保研」是开关**：宽屏点它收起/展开抽屉（不跳转页面，`panelOverride` 覆盖「跟随路由」的默认开合，路由一变就恢复默认）；回到没有分区的页面时点它能展开上一次访问的分区面板（`lastArea` 记忆，从未访问过则落到材料库）。窄屏（<lg）点它切换遮罩抽屉。
- **设计 token**：dub 浅色主题（bg/border/content 五档色阶）定义在 `globals.css`，兼容性 CSS hack 必须放 `@layer base`。
- **表单**：档案页自动保存（防抖 800ms）；数值输入统一 `sanitizeNum`（仅数字/长度/钳制）；Chrome autofill 蓝底已在 `@layer base` 覆盖。
- **约定**：文案全中文；经历条目必须有可核验指标；生成类功能未接大模型前界面必须注明「本地模板拼装」。

## 板块文档

| 板块 | 路由 | 文档 | 状态 |
|---|---|---|---|
| 档案 | `/profile` | [档案](./档案/README.md) | 已实现（含只读荣誉聚合） |
| 材料库 | `/materials` | [材料库](./材料库/README.md) | 已实现（12 类文件夹独立界面） |
| 院校 | `/targets` | [院校](./院校/README.md) | 六个真路由：总览 / 四个批次 / 日历 + 单校详情 |
| 导师 | `/advisors` | [导师](./导师/README.md) | 已实现：学校 → 学院 → 导师三级展开 + 套磁进度 |
| AI 对话 | `/statement` | [AI 对话](./AI对话/README.md) | 本地模板文书已实现，LLM 未接入 |
| AI 中心 | `/ai` | [AI 中心](./AI中心/README.md) | 已实现：模型管理页（服务商实体分组 + 模型清单 + 按功能分配模型）+ 流式端点 |
| 课程学习 | `/learn` | [课程学习](./课程学习/README.md) | 占位页（Beta） |
