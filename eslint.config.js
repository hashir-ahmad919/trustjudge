import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier/flat";

const forbidden = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "packages/core/forbidden-imports.json"),
    "utf8",
  ),
);

export default defineConfig(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/test-results/**",
      "**/playwright-report/**",
      // Imports the packed tarballs, which only exist in the throwaway project
      // run.mjs creates. tsc checks these files there, against the real install.
      "scripts/consumer-smoke/project/**",
    ],
  },
  js.configs.recommended,
  // Type-aware rules catch things like a forgotten `await` on an async matcher.
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.js"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // Architecture rule: core is framework-free. Adapters own the framework code.
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...forbidden.packages.flatMap((name) => [name, `${name}/*`]),
                ...forbidden.scopes.map((scope) => `${scope}/*`),
              ],
              message:
                "@trustjudge/core must not import a test framework. Put framework code in an adapter package.",
            },
          ],
        },
      ],
    },
  },
  // Must be last: turns off style rules that would fight with Prettier.
  prettier,
);
