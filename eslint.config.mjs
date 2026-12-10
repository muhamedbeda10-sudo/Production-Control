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
    // the popups' text, copied as is from the sheet's Report.gs (D202; becomes typed code in H5 S7)
    "lib/tracking/notes.js",
    // the planner (Python + its own Next.js screens) has its own tooling
    "planner/**",
  ]),
]);

export default eslintConfig;
