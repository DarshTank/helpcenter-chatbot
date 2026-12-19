import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The bot reads the help-centre articles and the batch results from disk at runtime;
  // include those files in every server function when deployed (e.g. on Vercel).
  outputFileTracingIncludes: {
    "/**": ["./data/**/*", "./output/answers.detailed.json"],
  },
  // firebase-admin uses Node APIs and native gRPC: load it at runtime instead of bundling it.
  serverExternalPackages: ["firebase-admin"],
};

export default nextConfig;
