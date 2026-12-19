import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { build } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pkgRoot, "../..");

async function run() {
  const outDir = path.join(pkgRoot, "dist-browser");
  const shimOutDir = path.join(pkgRoot, ".dist-buffer-shim");

  await build({
    configFile: false,
    build: {
      outDir: shimOutDir,
      emptyOutDir: true,
      target: "chrome78",
      minify: false,
      lib: {
        entry: path.join(pkgRoot, "src/buffer-shim.ts"),
        name: "__TKeyBufferShim",
        formats: ["iife"],
        fileName: () => "buffer-shim.iife.js",
      },
      rolldownOptions: {
        external: [],
      },
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      global: "globalThis",
    },
  });

  const shimPath = path.join(shimOutDir, "buffer-shim.iife.js");
  const shimCode = fs.readFileSync(shimPath, "utf8");
  fs.rmSync(shimOutDir, { recursive: true, force: true });

  await build({
    configFile: false,
    resolve: {
      alias: {
        "@tkey/common-types": path.join(repoRoot, "packages/common-types/dist/lib.esm/index.js"),
        "@tkey/core": path.join(repoRoot, "packages/core/dist/lib.esm/index.js"),
        "@tkey/service-provider-base": path.join(repoRoot, "packages/service-provider-base/dist/lib.esm/index.js"),
        "@tkey/service-provider-torus": path.join(repoRoot, "packages/service-provider-torus/dist/lib.esm/index.js"),
        "@tkey/storage-layer-torus": path.join(repoRoot, "packages/storage-layer-torus/dist/lib.esm/index.js"),
        "@tkey/web-storage": path.join(repoRoot, "packages/web-storage/dist/lib.esm/index.js"),
        "@tkey/security-questions": path.join(repoRoot, "packages/security-questions/dist/lib.esm/index.js"),
        "@tkey/share-serialization": path.join(repoRoot, "packages/share-serialization/dist/lib.esm/index.js"),
        "@tkey/seed-phrase": path.join(repoRoot, "packages/seed-phrase/dist/lib.esm/index.js"),
      },
    },
    build: {
      outDir,
      emptyOutDir: true,
      target: "chrome78",
      minify: false,
      lib: {
        entry: path.join(pkgRoot, "src/browser.ts"),
        name: "TKeyTSSBundle",
        formats: ["umd"],
        fileName: () => "tkey-tss.umd.js",
      },
      rolldownOptions: {
        external: [],
      },
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      global: "globalThis",
    },
  });

  const umdPath = path.join(outDir, "tkey-tss.umd.js");
  const umdCode = fs.readFileSync(umdPath, "utf8");
  fs.writeFileSync(umdPath, `${shimCode}\n${umdCode}`, "utf8");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

