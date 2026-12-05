import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@ark/proto": path.resolve(__dirname, "../ark-proto/gen/ts"),
    },
    dedupe: ["@bufbuild/protobuf", "@connectrpc/connect"],
  },
  server: {
    port: 5173,
    fs: {
      allow: [".."],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-dom/client"],
          "rpc-vendor": [
            "@bufbuild/protobuf",
            "@connectrpc/connect",
            "@connectrpc/connect-web",
          ],
          "ui-vendor": ["lucide-react", "zustand"],
          "flow-vendor": ["@xyflow/react"],
        },
      },
    },
  },
});
