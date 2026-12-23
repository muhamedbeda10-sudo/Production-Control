import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { builtinRules } from "eslint/use-at-your-own-risk";

// The standards' warnings (docs/design-system.md, docs/formatting.md, docs/architecture.md; #280). They warn, so the
// old code still passes while it moves to the kit; the ratchets in tests/guards/ fail when a count rises. A family
// turns to "error" once its ratchet count is 0 (it moves to UI_DONE; every UI family has). ESLint lets a rule have one severity per file, so the warnings use
// their own rule names: guard/ui-syntax (a copy of no-restricted-syntax) and @typescript-eslint/no-restricted-imports.
const guard = { rules: { "ui-syntax": builtinRules.get("no-restricted-syntax"), "ui-done": builtinRules.get("no-restricted-syntax") } };
const FORMAT = [
  { selector: "CallExpression[callee.property.name=/^toLocale(String|DateString|TimeString)$/]", message: "Format through lib/domain/format.ts (docs/formatting.md)." },
  { selector: "CallExpression[callee.property.name='toFixed']", message: "Format through lib/domain/format.ts: formatNumber(v, dp) (docs/formatting.md)." },
  { selector: "MemberExpression[object.name='Intl']", message: "Add the format to lib/domain/format.ts (docs/formatting.md)." },
];
// families whose ratchet reached 0 (tests/guards/baseline/designLint.json): errors, as guard/ui-done
const UI_DONE = [
  { selector: "JSXOpeningElement[name.name='select']", message: "Use FilterSelect (a filter) or Select (a form field, components/primitives.tsx), not a native <select> (docs/design-system.md)." },
  { selector: "JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='type']:matches([value.value=/^(date|datetime-local|month|week)$/], [value.expression.value=/^(date|datetime-local|month|week)$/])", message: "Use DateSlicer in a bar, DateInput (components/primitives.tsx) in a form, not a native date input (docs/design-system.md)." },
  { selector: "JSXAttribute[name.name='role']:matches([value.value='dialog'], [value.expression.value='dialog'])", message: "Use Modal, Drawer (components/Modal.tsx) or FloatingPanel (components/Popover.tsx) for a dialog (docs/design-system.md)." },
  { selector: "JSXAttribute[name.name='className'][value.value=/(^|\\s)pill(\\s|$)/], JSXAttribute[name.name='className'] TemplateElement[value.raw=/(^|\\s)pill(\\s|$)/]", message: "Use Badge (components/Badge.tsx) for a status, badgeClass on a control drawn as one (docs/design-system.md)." },
  { selector: "JSXAttribute[name.name='className'][value.value=/(^|\\s)seg(\\s|$)/], JSXAttribute[name.name='className'] TemplateElement[value.raw=/(^|\\s)seg(\\s|$)/]", message: "Use Segmented (components/primitives.tsx) for a switch between a few choices (docs/design-system.md)." },
  { selector: "CallExpression[callee.name='confirm'][arguments.0.type=/^(Literal|TemplateLiteral)$/], CallExpression[callee.object.name='window'][callee.property.name='confirm']", message: "Use useConfirm (components/dialogs.tsx), never the browser's confirm() (docs/design-system.md)." },
];
// A "use client" file loads engine types only: a value import of the engine (its entry or an inner file) puts engine
// code in the browser's bundle (docs/performance.md 3, #291). The imports a client file reaches through lib/ are
// followed by tests/guards/architecture.test.ts (engine-run-in-client-bundle).
const ENGINE_IN_CLIENT = {
  selector: "Program:has(> ExpressionStatement[directive='use client']) ImportDeclaration[importKind='value'][source.value=/(^@\\u002Flib\\u002Ftracking\\u002F|^[.][.]?\\u002F(.*\\u002F)?)engine($|\\u002F)/]:has(ImportSpecifier[importKind='value'], ImportDefaultSpecifier, ImportNamespaceSpecifier)",
  message: "A client file imports engine types only (`import type`): figures come from a feed or a server action (docs/performance.md 3).",
};
const layers = (...patterns) => ["warn", { patterns }];
const NO_PRISMA = { group: ["@prisma/client", "@/lib/db"], allowTypeImports: true, message: "Screens read data through lib/server and server actions, never Prisma." };
// `up`: the relative climb that leaves the engine; the pure rules moved to lib/domain/rules/ are the one way out
// (docs/architecture.md, tests/guards/architecture.test.ts)
const engineOnly = (up) => layers({ regex: `^(?:@/|${up}(?!\\.\\./domain/rules/))`, allowTypeImports: true, message: "The engine imports nothing from outside itself but lib/domain/rules/ (docs/architecture.md)." });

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
  // Every <input> names its type, so the control style (app/(now)/globals.css)
  // and the phone keyboards always know what it is (UI2-1).
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: 'JSXOpeningElement[name.name="input"]:not(:has(JSXAttribute[name.name="type"])):not(:has(JSXSpreadAttribute))',
        message: 'Give every <input> a type (type="text" for a plain field).',
      }, ENGINE_IN_CLIENT],
    },
  },
  // the same engine rule in the client files the block above does not cover (no-restricted-syntax keeps one list a file)
  {
    files: ["app/**/*.ts", "components/**/*.ts", "lib/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ENGINE_IN_CLIENT] },
  },
  // The standards' warnings (see `guard` above).
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    // the kit itself (as tests/guards/designLint.test.ts)
    ignores: ["components/{Modal,Popover,dialogs,primitives,DataTable,FilterControls,Badge}.tsx", "components/themeInit.ts"],
    plugins: { guard },
    rules: { "guard/ui-syntax": ["warn", ...FORMAT], "guard/ui-done": ["error", ...UI_DONE] },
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
    rules: { "@typescript-eslint/no-restricted-imports": engineOnly("\\.\\./") },
  },
  {
    files: ["lib/tracking/engine/*/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-restricted-imports": engineOnly("\\.\\./\\.\\./") },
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
