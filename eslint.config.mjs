import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Every chart zooms through its container (components/charts/zoom.tsx).
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    ignores: ["components/charts/zoom.tsx"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{ name: "recharts", importNames: ["ResponsiveContainer"], message: "Import ResponsiveContainer from @/components/charts/zoom — it makes the chart zoomable." }],
      }],
    },
  },
  // Every <input> names its type, so the control style (app/globals.css)
  // and the phone keyboards always know what it is (UI2-1).
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: 'JSXOpeningElement[name.name="input"]:not(:has(JSXAttribute[name.name="type"])):not(:has(JSXSpreadAttribute))',
        message: 'Give every <input> a type (type="text" for a plain field).',
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // bundles the Dockerfile builds (gitignored)
    "scripts/dist/**",
    "lib/server/ai/schemaText.generated.ts",
    // the planner (Python + its own Next.js screens) has its own tooling
    "planner/**",
  ]),
]);

export default eslintConfig;
