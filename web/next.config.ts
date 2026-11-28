import type { NextConfig } from "next";

const backendBase = (
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://longivity-backend.onrender.com"
).replace(/\/$/, "");

const nextConfig: NextConfig = {
  // output: "standalone" removed — using Render native Node.js runtime
  // which runs `next start` directly (reads PORT env var automatically)
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendBase}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
