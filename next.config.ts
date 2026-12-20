import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Urdu fonts come from next/font/google (display=swap, never render-blocking).
  experimental: {
    optimizePackageImports: ["drizzle-orm"],
  },
};

export default nextConfig;
