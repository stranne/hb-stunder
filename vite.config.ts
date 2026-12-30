/// <reference types="vitest/config" />

import path from "node:path";
import { fileURLToPath } from "node:url";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import react from "@vitejs/plugin-react";
import { msw } from "msw/vite";
import { defineConfig, lazyPlugins } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";
import { browserLaunchOptions } from "./scripts/browser-launch-options.ts";
import { contentSecurityPolicy } from "./scripts/content-security-policy.ts";

const dirname = path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "/",
  fmt: {
    ignorePatterns: [
      "openapi/openapi.yaml",
      "src/api/generated/**",
      // Storybook installs these and records their hashes.
      ".agents/skills/**",
      ".claude/skills/**",
      "skills-lock.json",
    ],
  },
  lint: {
    plugins: ["react", "typescript", "oxc"],
    rules: {
      "react/rules-of-hooks": "error",
      "react/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
        },
      ],
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
  },
  // In its default mode, the MSW plugin serves its worker in development and never emits it here.
  plugins: lazyPlugins(() => [react(), msw(), contentSecurityPolicy()]),
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
        },
      },
      {
        extends: true,
        plugins: [
          storybookTest({
            configDir: path.join(dirname, ".storybook"),
          }),
        ],
        test: {
          name: "storybook",
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: browserLaunchOptions }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
