import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Motorul Prisma (fișier binar) trebuie inclus explicit în funcțiile serverless.
  outputFileTracingIncludes: {
    "/api/**": ["./node_modules/.prisma/client/**", "./node_modules/@prisma/client/**"],
  },
};

export default nextConfig;
