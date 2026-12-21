import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Picks up ./i18n/request.ts automatically.
const withNextIntl = createNextIntlPlugin();

const isStaticExport = process.env.STATIC_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.trim() || "";

const config: NextConfig = {
  ...(isStaticExport
    ? {
        output: "export" as const,
        trailingSlash: true,
        images: { unoptimized: true },
        ...(basePath ? { basePath } : {}),
      }
    : process.env.NEXT_OUTPUT === "standalone"
      ? { output: "standalone" as const }
      : {}),
  // pg-boss / pg use native Node APIs; keep them out of the bundle.
  serverExternalPackages: ["pg-boss", "pg"],
  transpilePackages: [
    "@freelance/ontology",
    "@freelance/services",
    "@freelance/db",
    "@freelance/ai",
    "@freelance/graph-engine",
    "@freelance/estimation",
    "@freelance/documents",
    "@freelance/mcp-server",
    "@freelance/config",
  ],
  ...(!isStaticExport
    ? {
        async headers() {
          return [
            {
              source: "/(.*)",
              headers: [
                {
                  key: "Content-Security-Policy",
                  value:
                    "frame-ancestors 'self' https://8-chems.github.io https://*.github.io http://localhost:*",
                },
              ],
            },
          ];
        },
      }
    : {}),
};
export default withNextIntl(config);
