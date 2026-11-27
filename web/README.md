# 保研 Studio · Web

Next.js 16 App Router 应用，开发端口固定为 `3001`。

- 项目总索引：[../docs/README.md](../docs/README.md)
- 首次运行：[../docs/快速开始.md](../docs/快速开始.md)
- 代码导航：[../docs/架构与代码导航.md](../docs/架构与代码导航.md)
- 数据边界：[../docs/数据与存储.md](../docs/数据与存储.md)

在 `web/` 目录执行；前两行只在仓库根目录首次准备数据目录与 `.env`，已有文件不覆盖：

```bash
mkdir -p ../data/uploads
if [ ! -f ../.env ]; then printf 'DATA_DIR="data"\n' > ../.env; fi
npm install
npm run db:migrate
npm run db:generate
npm run dev
```

根 `.env` 必须配置已存在的 `DATA_DIR`；不要提交 `.env`、`data/` 或密钥。
