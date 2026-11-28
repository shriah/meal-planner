import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@resvg/resvg-js"],
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
