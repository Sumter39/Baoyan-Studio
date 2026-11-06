import "dotenv/config";
import { defineConfig } from "prisma/config";

import { dataProfile } from "./src/lib/data-profile";

// 与运行时共用同一份数据档案，避免「CLI 改的是 real、应用跑的是 mock」
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: dataProfile.dbUrl },
});
