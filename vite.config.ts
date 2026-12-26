import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "src/web/public",
  server: { proxy: { "/api": { target: "http://127.0.0.1:3309", ws: true } } },
});
