import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";

export default {
  tests: "./tests/e2e/phase5-patchbay-timemachine.e2e.ts",
  targets: [
    {
      engine: web(),
      app: {
        url: process.env.APP_URL ?? "http://127.0.0.1:4173",
        command: {
          executable: "bun",
          args: ["run", "preview", "--port", "4173", "--host", "127.0.0.1"],
        },
        readyUrl: "http://127.0.0.1:4173",
      },
    },
  ],
} satisfies E2EConfig;
