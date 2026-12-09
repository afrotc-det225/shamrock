import { defineConfig } from "vite";
export default defineConfig({
  worker: {format:"es",rollupOptions:{output:{inlineDynamicImports:true}}},
  build: { outDir: "dist", rollupOptions: {input:["index.html","workspace-start/index.html"]} },
  server: { host: "127.0.0.1" },
});
