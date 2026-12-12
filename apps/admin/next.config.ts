import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@citybuddy/shared", "@citybuddy/ui"],
  eslint: {
    dirs: ["src"],
  },
  // 生产环境把 API 地址透出给客户端
  env: {
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1",
  },
};

export default nextConfig;
