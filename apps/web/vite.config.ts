import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
const proxy = Object.fromEntries(
  ["applications", "examinations", "evaluation", "publication"].map((name) => [
    "/api/" + name + "/",
    {
      target:
        process.env[name.toUpperCase() + "_URL"] ?? "http://" + name + ":3000",
      rewrite: (p: string) => p.slice(5 + name.length),
    },
  ]),
);
export default defineConfig({
  plugins: [react(), tailwind()],
  server: { proxy },
  preview: { proxy, host: "0.0.0.0", port: 3000 },
  build: { outDir: "../../dist/web", emptyOutDir: true },
});
