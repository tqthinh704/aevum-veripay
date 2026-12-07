import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  plugins: [react()],
  server: { port: 3000, proxy: { "/api": "http://127.0.0.1:3001" } },
  build: { rollupOptions: { input: { main: resolve(root,"index.html"), xborder: resolve(root,"xborder.html") } } }
});
