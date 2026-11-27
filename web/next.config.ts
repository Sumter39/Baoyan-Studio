import os from "node:os";
import type { NetworkInterfaceInfo } from "node:os";
import type { NextConfig } from "next";

// dev 允许来源：动态收集本机全部 IPv4。校园网 DHCP 天天换 IP（100.77.224.18 用一天就作废），
// 热点固定 137.1，写死名单会过期，动态收集一劳永逸；IPv6 回环 [::1] 不在 networkInterfaces 的 IPv4 里，单独补
const devOrigins = [
  "127.0.0.1",
  "localhost",
  "[::1]",
  ...Object.values(os.networkInterfaces())
    .flat()
    .filter((info): info is NetworkInterfaceInfo => !!info && String(info.family) === "IPv4" && !info.internal)
    .map((info) => info.address),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  // 关响应压缩：compression 会把 SSE（text/event-stream）缓冲成 burst 到达，
  // 生成直播变成一顿一顿蹦字；实测 next.config 求值时 NODE_ENV 时序不可靠，
  // 直接字面量关（standalone 生产同样无压缩，内网部署带宽可接受）
  compress: false,
  // pdfjs 的 fake worker 用相对路径动态 import pdf.worker.mjs，打包进 .next chunks 会断链，
  // 外置成 node_modules 原生解析（mammoth/word-extractor 打包无碍，顺带外置更稳）
  serverExternalPackages: ["pdfjs-dist", "mammoth", "word-extractor"],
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
