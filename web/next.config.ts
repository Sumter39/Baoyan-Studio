import os from "node:os";
import type { NetworkInterfaceInfo } from "node:os";
import type { NextConfig } from "next";

// dev 允许来源：动态收集本机全部 IPv4。校园网 DHCP 天天换 IP（100.77.224.18 用一天就作废），
// 热点固定 137.1，写死名单会过期，动态收集一劳永逸
const devOrigins = [
  "127.0.0.1",
  "localhost",
  ...Object.values(os.networkInterfaces())
    .flat()
    .filter((info): info is NetworkInterfaceInfo => !!info && String(info.family) === "IPv4" && !info.internal)
    .map((info) => info.address),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  output: "standalone",
  // file tracing 会把根目录杂文件抄进 standalone 产物，逐项排除（已实测删掉不影响运行）
  outputFileTracingExcludes: {
    "*": [
      "./AGENTS.md",
      "./README.md",
      "./components.json",
      "./eslint.config.mjs",
      "./next.config.ts",
      "./package-lock.json",
      "./prisma.config.ts",
      "./tsconfig.json",
      "./tsconfig.tsbuildinfo",
      "./.gitignore",
      "./.next-dev.log",
      "./src/**",
      "./prisma/**",
      "./.scratch/**",
    ],
  },
  allowedDevOrigins: devOrigins,
  // 纯跳转走 Next 层重定向（真 307）；放在页面里 redirect() 会被流式渲染成
  // 「HTML + meta refresh」，首屏要多等 1 秒
  async redirects() {
    return [
      { source: "/", destination: "/profile", permanent: false },
      { source: "/targets/calendar", destination: "/targets", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
