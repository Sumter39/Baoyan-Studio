# 保研 Studio

本地优先的保研工作台：档案、材料、院校、导师、AI 文书与课程学习共用一套事实库。

## 从这里开始

- [文档总索引](docs/README.md)
- [快速开始](docs/快速开始.md)
- [架构与代码导航](docs/架构与代码导航.md)
- [数据与存储](docs/数据与存储.md)
- [AI 运行时](docs/AI运行时.md)
- [风格规范](docs/风格规范/README.md)
- [构建与交付](docs/构建与交付/README.md)

## 开发

```bash
mkdir -p data/uploads
if [ ! -f .env ]; then printf 'DATA_DIR="data"\n' > .env; fi
cd web
npm install
npm run db:migrate
npm run db:generate
npm run dev
```

访问 <http://localhost:3001>。根 `.env` 必须配置已存在的 `DATA_DIR`；用户数据、密钥与私有测试数据不提交到版本库。
