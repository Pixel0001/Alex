import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Motorul Prisma (fișier binar) trebuie inclus explicit în funcțiile serverless.
  outputFileTracingIncludes: {
    "/api/**": ["./generated/prisma/**"],
  },
};

export default nextConfig;
