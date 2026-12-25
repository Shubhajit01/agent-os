import { fileURLToPath } from "node:url"
import solid from "@solidjs/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [solid(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Else the dev server loads a second copy of the core beside the one in @ui-sdk/solid.
  optimizeDeps: { exclude: ["@ui-sdk/core"] },
  build: { outDir: "dist", emptyOutDir: true },
})
