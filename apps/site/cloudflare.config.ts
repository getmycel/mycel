import { defineConfig } from "cf/config";

/** getmycel.dev: the landing page, static assets only (`public/`). */
export default defineConfig({
  worker: {
    name: "mycel-site",
    compatibilityDate: "2026-11-01",
    workersDev: false,
    previewUrls: false,
    domains: ["getmycel.dev"],
  },
});
