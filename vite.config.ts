import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

const projectRoot = import.meta.dirname;

export default defineConfig({
  plugins: [react(), tailwindcss(), jsxLocPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(projectRoot, "client", "src"),
      "@shared": path.resolve(projectRoot, "shared"),
      "@assets": path.resolve(projectRoot, "attached_assets"),
    },
  },
  envDir: projectRoot,
  root: path.resolve(projectRoot, "client"),
  publicDir: path.resolve(projectRoot, "client", "public"),
  build: {
    outDir: path.resolve(projectRoot, "dist/public"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "wouter"],
          trpc: ["@trpc/client", "@trpc/react-query", "@tanstack/react-query", "superjson"],
          charts: ["recharts"],
          stripe: ["@stripe/stripe-js"],
        },
      },
    },
  },
  server: {
    host: true,
    // Vite is used only for local development. Production serves the built
    // client through Express, so no platform-specific host allowlist is needed.
    allowedHosts: ["localhost", "127.0.0.1", "::1"],
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
