import type { NextConfig } from "next";

// The app is client-side: data lives in the browser's IndexedDB.
// Server routes (for price APIs with secret keys) arrive in Phase 3, so deploy on Vercel.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
