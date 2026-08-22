import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Renderer-only build. Electron's main/preload stay plain CommonJS at the root.
export default defineConfig({
  root: resolve(__dirname, "renderer"),
  base: "./", // relative paths so the output loads over file://
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(__dirname, "dist/renderer"),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
