import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// Vite 构建与本地开发代理配置
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8765",
        changeOrigin: true,
      },
    },
  },
  build: {
    // 打包输出至根目录 web_dist, 由 server.py 优先托管, 保留原 web/ 目录零损回退
    outDir: path.resolve(__dirname, "../web_dist"),
    emptyOutDir: true,
  },
});
