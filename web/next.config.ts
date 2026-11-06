import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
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
