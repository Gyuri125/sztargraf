import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// GitHub Pages serves the site from /<repo-name>/, so graph.json and the JS bundles need this base.
export default defineConfig({
  base: "/sztargraf/",
  plugins: [react(), tailwindcss()],
});
