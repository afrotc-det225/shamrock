import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { workspaceDocuments } from "./src/page-url.js";

const dist=new URL("./dist/",import.meta.url);
const template=await readFile(new URL("workspace-start/index.html",dist),"utf8");
const marker="<!--workspace-start-->";
if (!template.includes(marker)) throw new Error("Workspace HTML template is missing its loading frame");
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true,include:[]}});
try {
  const {default:WorkspaceStartup}=await server.ssrLoadModule("/src/WorkspaceStartup.jsx");
  for (const entry of [{path:"/workspace-start/"}, ...workspaceDocuments()]) {
    const folder=new URL(entry.path.slice(1),dist);
    const content=renderToStaticMarkup(createElement(WorkspaceStartup,entry));
    await mkdir(folder,{recursive:true});
    await writeFile(new URL("index.html",folder),template.replace(marker,()=>content));
  }
} finally {
  await server.close();
}

// Only these public files may bypass the hostname proxy. With asset-first
// routing, an unknown fingerprint still reaches the application Worker.
const proxyAssets=new URL("../hostname-proxy/dist/",import.meta.url);
await rm(proxyAssets,{recursive:true,force:true});
await mkdir(proxyAssets,{recursive:true});
for (const name of ["assets","shamrock.svg","shamrock.png","_headers"]) {
  await cp(new URL(name,dist),new URL(name,proxyAssets),{recursive:true});
}
