import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { builtinRules } from "eslint/use-at-your-own-risk";

// The standards' warnings (docs/design-system.md, docs/formatting.md, docs/architecture.md; #280). They warn, so the
// old code still passes while it moves to the kit; the ratchets in tests/guards/ fail when a count rises. A family
// turns to "error" once its ratchet count is 0 (it moves from UI to UI_DONE). ESLint lets a rule have one severity per file, so the warnings use
// their own rule names: guard/ui-syntax (a copy of no-restricted-syntax) and @typescript-eslint/no-restricted-imports.
const guard = { rules: { "ui-syntax": builtinRules.get("no-restricted-syntax"), "ui-done": builtinRules.get("no-restricted-syntax") } };
const FORMAT = [
  { selector: "CallExpression[callee.property.name=/^toLocale(String|DateString|TimeString)$/]", message: "Format through lib/domain/format.ts (docs/formatting.md)." },
  { selector: "CallExpression[callee.property.name='toFixed']", message: "Format through lib/domain/format.ts: formatNumber(v, dp) (docs/formatting.md)." },
  { selector: "MemberExpression[object.name='Intl']", message: "Add the format to lib/domain/format.ts (docs/formatting.md)." },
];
const UI = [
  { selector: "JSXAttribute[name.name='role']:matches([value.value='dialog'], [value.expression.value='dialog'])", message: "Use Modal (components/Modal.tsx) for a dialog (docs/design-system.md)." },
];
// families whose ratchet reached 0 (tests/guards/baseline/designLint.json): errors, as guard/ui-done
const UI_DONE = [
  { selector: "JSXOpeningElement[name.name='select']", message: "Use FilterSelect (a filter) or Select (a form field, components/primitives.tsx), not a native <select> (docs/design-system.md)." },
  { selector: "JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='type']:matches([value.value=/^(date|datetime-local|month|week)$/], [value.expression.value=/^(date|datetime-local|month|week)$/])", message: "Use DateSlicer in a bar, DateInput (components/primitives.tsx) in a form, not a native date input (docs/design-system.md)." },
  { selector: "CallExpression[callee.name='confirm'][arguments.0.type=/^(Literal|TemplateLiteral)$/], CallExpression[callee.object.name='window'][callee.property.name='confirm']", message: "Use useConfirm (components/dialogs.tsx), never the browser's confirm() (docs/design-system.md)." },
];
const layers = (...patterns) => ["warn", { patterns }];
const NO_PRISMA = { group: ["@prisma/client", "@/lib/db"], allowTypeImports: true, message: "Screens read data through lib/server and server actions, never Prisma." };
const engineOnly = (up) => layers({ group: ["@/*", up], allowTypeImports: true, message: "The engine imports nothing from outside itself (docs/architecture.md)." });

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
  // The standards' warnings (see `guard` above).
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    // the kit itself (as tests/guards/designLint.test.ts)
    ignores: ["components/{Modal,Popover,dialogs,primitives,DataTable,FilterControls}.tsx", "components/themeInit.ts"],
    plugins: { guard },
    rules: { "guard/ui-syntax": ["warn", ...UI, ...FORMAT], "guard/ui-done": ["error", ...UI_DONE] },
  },
  {
    files: ["lib/**/*.{ts,tsx}"],
    ignores: ["lib/domain/format.ts", "**/*.test.ts"],
    plugins: { guard },
    rules: { "guard/ui-syntax": ["warn", ...FORMAT] },
  },
  // Layer boundaries (docs/architecture.md): each layer imports only the layers below it.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": layers(NO_PRISMA),
    },
  },
  {
    files: ["components/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": layers(NO_PRISMA,
        { group: ["@/lib/tracking/engine", "@/lib/tracking/engine/*"], allowTypeImports: true, message: "Components import engine types only; figures come from a feed or a server action." }),
    },
  },
  {
    files: ["lib/domain/**/*.{ts,tsx}"],
    ignores: ["**/*.test.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": layers(
        { group: ["@/lib/server/*", "@/lib/db", "@/lib/tracking/*", "@/components/*", "@/app/*", "server-only", "@prisma/client", "../*"], allowTypeImports: true, message: "lib/domain is pure: it imports lib/domain only (docs/architecture.md)." }),
    },
  },
  {
    files: ["lib/tracking/engine/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-restricted-imports": engineOnly("../*") },
  },
  {
    files: ["lib/tracking/engine/*/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-restricted-imports": engineOnly("../../*") },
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
