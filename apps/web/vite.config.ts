import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8")) as {
  version?: string;
};
const isCapacitor = process.env.CAPACITOR_BUILD === "true";

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version ?? "1.0.0"),
  },
  plugins: [
    react(),
    tailwindcss(),
    ...(!isCapacitor
      ? [
          VitePWA({
            registerType: "autoUpdate",
            includeAssets: ["icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"],
            manifest: {
              name: "IronSpark — Fitness & Nutrition",
              short_name: "IronSpark",
              description: "Self-hosted SparkyFitness nutrition & Hevy-style strength training platform",
              theme_color: "#0B0E14",
              background_color: "#0B0E14",
              display: "standalone",
              orientation: "portrait",
              start_url: "/",
              icons: [
                {
                  src: "/icons/icon-192.png",
                  sizes: "192x192",
                  type: "image/png",
                },
                {
                  src: "/icons/icon-512.png",
                  sizes: "512x512",
                  type: "image/png",
                },
                {
                  src: "/icons/icon-512.png",
                  sizes: "512x512",
                  type: "image/png",
                  purpose: "any maskable",
                },
              ],
            },
            workbox: {
              navigateFallbackDenylist: [/^\/api\//, /^\/health/],
              runtimeCaching: [
                {
                  urlPattern: ({ url }) => url.pathname.startsWith("/api/") || url.pathname === "/health",
                  handler: "NetworkOnly",
                },
              ],
            },
          }),
        ]
      : []),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/health": "http://127.0.0.1:3000",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ["recharts"],
          qrcode: ["html5-qrcode"],
          dndkit: ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"],
        },
      },
    },
  },
});
