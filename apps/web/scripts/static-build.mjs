import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";

const webRoot = resolve(import.meta.dirname, "..");
const stageDir = resolve(webRoot, "../.web-static-stage");
const outDir = resolve(webRoot, "out");
const targetArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6) || process.env.STATIC_OUT_DIR;

if (existsSync(stageDir)) {
  rmSync(stageDir, { recursive: true, force: true });
}
mkdirSync(stageDir, { recursive: true });

try {
  // Copy source folders into .static-stage, excluding app/api (not supported in static export)
  for (const item of ["app", "studio", "i18n", "messages", "lib", "next.config.ts", "tsconfig.json", "package.json", "next-env.d.ts"]) {
    const src = resolve(webRoot, item);
    if (!existsSync(src)) continue;
    cpSync(src, resolve(stageDir, item), {
      recursive: true,
      filter: (p) => !p.replace(/\\/g, "/").includes("/app/api"),
    });
  }

  // Junction node_modules so Next.js resolves all workspace & npm deps without copying
  const nmSrc = resolve(webRoot, "node_modules");
  if (existsSync(nmSrc)) {
    symlinkSync(nmSrc, resolve(stageDir, "node_modules"), "junction");
  }

  execSync("npx next build", {
    cwd: stageDir,
    stdio: "inherit",
    env: {
      ...process.env,
      STATIC_EXPORT: "1",
      NEXT_PUBLIC_STATIC_EXPORT: "1",
    },
  });

  const stageOut = resolve(stageDir, "out");
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  cpSync(stageOut, outDir, { recursive: true });

  if (targetArg) {
    const dest = resolve(webRoot, targetArg);
    mkdirSync(dest, { recursive: true });
    cpSync(outDir, dest, { recursive: true, force: true });
    console.log(`\nCopied static build to: ${dest}`);
  } else {
    console.log(`\nStatic build ready in: ${outDir}`);
  }
} finally {
  if (existsSync(stageDir)) {
    rmSync(stageDir, { recursive: true, force: true });
  }
}
