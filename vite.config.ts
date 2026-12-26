import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "src/web/public",
  plugins: [
    {
      name: "demo-index",
      configureServer(server) {
        // Match the public player route before Vite falls back to the main app.
        server.middlewares.use((req, _res, next) => {
          req.url = req.url?.replace(/^\/demo\/?(?=\?|$)/, "/demo/index.html");
          next();
        });
      },
    },
  ],
  server: { proxy: { "/api": { target: "http://127.0.0.1:3309", ws: true } } },
});
