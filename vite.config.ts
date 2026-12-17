import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { applications } from "./apps/catalog.js";

export default defineConfig({
  base: "./",
  plugins: [react(), {
    name: "series-links",
    configureServer(server) {
      // 开发服务器同时支持发布地址与迁移前的源码书签。
      const aliases = new Map<string, string>();
      for (const { route, source, legacy } of applications) {
        aliases.set(route, source);
        if (legacy) {
          aliases.set(legacy, source);
          aliases.set("apps/" + legacy, source);
        }
      }
      server.middlewares.use((req, res, next) => {
        if (!("url" in req) || typeof req.url !== "string") return next();
        const url = new URL(req.url, "http://localhost");
        const path = url.pathname.slice(1).replace(/\/(index\.html)?$/, "");
        const source = aliases.get(path);
        if (!source) return next();
        res.writeHead(302, { Location: "/" + source + "/" + url.search });
        res.end();
      });
    },
  }],
});
