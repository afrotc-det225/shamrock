import { defineConfig } from "vite";
// The pinned HEIC codec embeds a worker in a JS string. Serve the same worker
// as a fingerprinted same-origin asset without allowing blob: scripts in CSP.
const heicWorker = {
  name: "shamrock-heic-worker",
  apply: "build",
  enforce: "pre",
  transform(code, id) {
    if (!id.endsWith("/heic-to/dist/csp/heic-to.js")) return;
    const start=code.indexOf("let t='(()=>");
    const end=code.indexOf(",e=new Blob([t],{type:\"application/javascript\"});i=new Worker(URL.createObjectURL(e))");
    const tail=code.indexOf(",i.onerror=",end);
    if (start<0 || end<=start || tail<=end) this.error("Review the HEIC worker packaging before upgrading the codec.");
    const source=this.parse(code.slice(start,end)).body[0].declarations[0].init.value;
    if (typeof source!=="string") this.error("Expected a static HEIC worker.");
    const asset=this.emitFile({type:"asset",name:"heic-worker.js",source});
    return code.slice(0,start)+"i=new Worker(import.meta.ROLLUP_FILE_URL_"+asset+")"+code.slice(tail);
  },
};
export default defineConfig({
  plugins: [heicWorker],
  worker: {format:"es",rollupOptions:{output:{inlineDynamicImports:true}}},
  build: { outDir: "dist", rollupOptions: {input:["index.html","workspace-start/index.html"]} },
  server: { host: "127.0.0.1" },
});
