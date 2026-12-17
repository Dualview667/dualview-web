import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  // A local app served from disk, so one bundle with the Stellar SDK is fine.
  build: { chunkSizeWarningLimit: 1000 },
  resolve: { alias: { "@dualview/core": fileURLToPath(new URL("./vendor/dualview-core/src/index.ts", import.meta.url)) } },
});
