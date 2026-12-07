import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig(
  globalIgnores(["**/node_modules/**", "**/dist/**"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // web must never see grading logic
    files: ["apps/web/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@quizroom/engine", "@quizroom/engine/*"],
              message: "web must not import engine",
            },
          ],
        },
      ],
    },
  },
  {
    // engine stays pure: no Node, no ambient clock or randomness
    files: ["packages/engine/**/*.ts"],
    ignores: ["packages/engine/**/*.test.ts", "packages/engine/src/test/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "path", "os", "crypto"],
              message: "engine must not use Node built-ins",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Date", property: "now", message: "inject the clock" },
        { object: "Math", property: "random", message: "inject the RNG" },
      ],
    },
  },
  {
    // schema depends on zod only
    files: ["packages/schema/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@quizroom/engine", "@quizroom/server"],
              message: "schema depends on zod only",
            },
          ],
        },
      ],
    },
  },
);
