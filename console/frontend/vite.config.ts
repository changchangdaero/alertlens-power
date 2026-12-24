import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 빌드 결과는 ../web 에 생성되어 Python 서버(server.py)가 그대로 제공한다.
export default defineConfig({
  plugins: [react()],
  base: "/",
  build: { outDir: "../web", emptyOutDir: true, chunkSizeWarningLimit: 900, sourcemap: false },
  server: { proxy: { "/api": "http://127.0.0.1:8080", "/reports": "http://127.0.0.1:8080" } },
});
