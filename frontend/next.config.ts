import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build de produção em contêiner (frontend/Dockerfile): gera .next/standalone com
  // apenas as dependências necessárias. Fora do Docker, `next start` segue funcionando.
  output: process.env.NEXT_OUTPUT_STANDALONE === "true" ? "standalone" : undefined,
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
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
