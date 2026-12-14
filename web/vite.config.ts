import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Dev-only helper: lets the image review page (#/debug) write web/public/data/image_reviews.json directly.
function saveReviews(): Plugin {
  return {
    name: "save-image-reviews",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__api/reviews", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          return res.end();
        }
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          try {
            JSON.parse(body); // refuse to write garbage
            fs.writeFileSync(path.resolve(__dirname, "public/data/image_reviews.json"), body, "utf-8");
            res.statusCode = 204;
          } catch {
            res.statusCode = 400;
          }
          res.end();
        });
      });
    },
  };
}

// GitHub Pages serves the site from /<repo-name>/, so graph.json and the JS bundles need this base.
export default defineConfig({
  base: "/sztargraf/",
  plugins: [react(), tailwindcss(), saveReviews()],
});
