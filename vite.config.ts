import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "src/web/public",
  server: { proxy: { "/api": "http://127.0.0.1:3309" } },
});
