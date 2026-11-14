<div align="center">

# 保研 Studio

**把保研路上的一切沉淀成一份事实库 —— 档案、材料、院校、导师、往来信，一个工作台全管。**

![Next.js](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748)
![SQLite](https://img.shields.io/badge/SQLite-单文件-003B57)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38BDF8)

[界面一览](#-界面一览) · [功能](#-功能一览) · [快速开始](#-快速开始) · [存储架构](#-存储架构) · [Roadmap](#-roadmap)

*个人项目，暂未开源许可。*

</div>

---

## ✨ 界面一览

*以下截图均由 `data_mock/` 中的虚构数据生成，与任何真实信息无关。*

| 档案 · 全字段自动保存的事实库 | 材料库 · 12 类文件夹与文件管线 |
|---|---|
| [![档案](docs/assets/profile.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/profile.png) | [![材料库](docs/assets/materials.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/materials.png) |

| 院校 · 三批次投递与进度 | 导师 · 三级聚合与套磁状态 |
|---|---|
| [![院校](docs/assets/targets.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/targets.png) | [![导师](docs/assets/advisors.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/advisors.png) |

| 往来信 · IMAP 双向自动同步 | AI 中心 · 消耗统计与趋势 |
|---|---|
| [![往来信](docs/assets/advisors-mail.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/advisors-mail.png) | [![AI 统计](docs/assets/ai-stats.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/ai-stats.png) |

| 文书 · 按事实库拼装草稿 | |
|---|---|
| [![文书](docs/assets/statement.png)](https://raw.githubusercontent.com/Sumter39/Baoyan-Studio/main/docs/assets/statement.png) | |

## ✨ 功能一览

| 模块 | 能做什么 |
|---|---|
| 📋 **档案** | 申请表事实库：基本信息 / 教育 / 经历（带可核验指标）/ 荣誉，全字段 800ms 防抖自动保存 |
| 🗂 **材料库** | 12 类文件夹独立界面，上传 ≤50MB 自动归类，Word/PDF 在线预览，派生文件（如 PDF 转档）状态追踪 |
| 🏛 **院校** | 夏令营 / 预推免 / 九推三批次 + 总览日历；一次投递 = 一所学校，校 → 方向两级材料挂接，进度与关键日期各自维护 |
| 👥 **导师** | 学校 → 学院 → 导师三级聚合，套磁进度（待联系 / 已发信 / 待确认 / 已接受 / 已婉拒）与招生情况分立，未回天数与未分析角标一眼可见 |
| ✉️ **往来信** | 绑定收件邮箱（IMAP + 授权码），双向自动同步、按收发人归到导师名下；微信式对话流，引用压成引用条，附件即点即下 |
| 🤖 **AI 中心** | 服务商 / 模型 / 功能指派三级管理（多服务商，密钥加密存储）；导师来信 AI 分析 → 待确认草稿，**AI 永不直接写库**；Token 消耗统计与趋势图 |

设计基调：本地优先、单一事实源、AI 只建议不落库。

## 🚀 快速开始

```bash
# 1. 安装依赖
cd web
npm install

# 2. 选数据源：项目根目录 .env 里只改这一行
#    DATA_DIR="data"          真实数据（data/）
#    DATA_DIR="data_mock"     演示数据（data_mock/）
#    DATA_DIR="D:/tmp/exp"    绝对路径也行，想加几套都行
#    三件套（app.db / uploads / .mail-secret）自动在该目录下派生
#    改完重启 dev server 生效
#    AI 功能另需在「模型管理」页配置服务商与密钥

# 3. 初始化数据库（空库起步）
npx prisma migrate deploy

# 4. 启动
npm run dev
```

打开 <http://localhost:3001>。

> **已有数据？** 把备份的 `data/` 文件夹放回项目根即可——数据库、密钥、全部文件都在里面，无需任何导入步骤。

## 🏛 存储架构

用户数据收敛在**一个目录**，备份即拷贝、隐私检查即查看：

```
data/
├─ app.db         # SQLite：档案 / 材料 / 院校 / 导师 / 邮件 / AI 配置与用量
├─ .mail-secret   # 授权码与 API Key 的 AES-256-GCM 密钥
└─ uploads/       # 文件本体（材料分类 / 院校材料 / 邮件附件）
```

- 整目录已被 `.gitignore` 排除，**永不进版本库**；
- 数据库只存相对路径，文件本体一律落 `<数据根>/uploads/`；
- 敏感字段（邮箱授权码、服务商 API Key）密文入库，密钥单独存放；
- 全部计算与存储发生在本机，无遥测、无云端依赖；
- **数据源只改一个词**：项目根 `.env` 里的 `DATA_DIR`（写目录本身，相对项目根或绝对路径都行），dev 与提交包读同一份同名文件；换演示数据把它改成 `data_mock` 即可，三件套（`app.db` / `uploads` / `.mail-secret`）整体跟着走。**没有任何默认值兜底**：缺 `DATA_DIR` 或目录不存在都会直接报错停下。`src/lib/data-profile.ts` 统一解析，`src/lib/stored-path.ts` 统一处理新旧两代 `storedPath`。

## 🧭 Roadmap

- [ ] AI 对话接入 LLM，按档案事实库生成文书（当前为本地模板拼装）
- [ ] 服务端定时同步邮件（当前依赖网页开着）
- [ ] 导师页批量操作与导出
- [ ] 材料版本对比视图

---

<div align="center">

*为一次保研而写的工作台。*

</div>
