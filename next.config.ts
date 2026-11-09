import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The desktop build needs a server it can copy into an installer, with
  // its dependencies traced: `standalone` produces exactly that. It is
  // gated on an environment variable so the hosted deployment keeps the
  // output it has today and is not affected by the downloadable version.
  ...(process.env.RADIOGENAI_DESKTOP === "1"
    ? {
        output: "standalone" as const,
        // The tracer copies what it finds in the project directory, and
        // what it finds there includes the previous build. Excluding
        // them keeps the installer from carrying a copy of itself.
        outputFileTracingExcludes: {
          "*": ["dist-desktop/**", "dist-installers/**", ".next/cache/**", "desktop/**", "model-servers/**"],
        },
      }
    : {}),
  serverExternalPackages: ["pdfjs-dist", "mammoth"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
    ];
  },
};

export default nextConfig;
