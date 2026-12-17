import js from "@eslint/js";
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import react from "@eslint-react/eslint-plugin";
import vitest from "@vitest/eslint-plugin";
import { defineConfig, globalIgnores } from "eslint/config";
import a11y from "eslint-plugin-jsx-a11y-x";
import playwright from "eslint-plugin-playwright";
import hooks from "eslint-plugin-react-hooks";
import imports from "eslint-plugin-simple-import-sort";
import testing from "eslint-plugin-testing-library";
import globals from "globals";
import tseslint from "typescript-eslint";

const reactStrict = react.configs["strict-type-checked"];
// Meta's compiler-backed hooks rules are the reference. Drop @eslint-react's copies.
const duplicateHooks = Object.keys(hooks.rules)
  .map((rule) => `@eslint-react/${rule}`)
  .filter((rule) => Object.hasOwn(reactStrict.rules, rule));

// Studio never contacts another host. Every request goes through model.ts to the
// same-origin API (AGENTS.md, docs/architecture.md).
const network = (allow = []) =>
  ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"]
    .filter((name) => !allow.includes(name))
    .map((name) => ({
      name,
      message: "Call the same-origin API through request() in model.ts.",
    }));
// Undeclared names that silently resolve to window properties (create-react-app).
const confusing = [
  "close",
  "event",
  "history",
  "length",
  "location",
  "name",
  "open",
  "parent",
  "print",
  "self",
  "status",
  "top",
].map((name) => ({ name, message: `Use window.${name} or a local binding.` }));

export default defineConfig(
  globalIgnores(["dist/", "playwright-report/", "test-results/"]),
  {
    linterOptions: {
      reportUnusedDisableDirectives: "error",
      reportUnusedInlineConfigs: "error",
    },
  },
  {
    files: ["**/*.{js,ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      comments.recommended,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { "simple-import-sort": imports },
    rules: {
      "@eslint-community/eslint-comments/require-description": "error",
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "as", objectLiteralTypeAssertions: "never" },
      ],
      "@typescript-eslint/consistent-type-exports": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-confusing-void-expression": [
        "error",
        { ignoreVoidReturningFunctions: true },
      ],
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/no-unnecessary-condition": [
        "error",
        { checkTypePredicates: true },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          caughtErrors: "all",
          ignoreRestSiblings: true,
          varsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/prefer-readonly": "error",
      // Options replace the strict preset's, so restate every one that stays off.
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        {
          allowAny: false,
          allowBoolean: false,
          allowNever: false,
          allowNullish: false,
          allowNumber: true,
          allowRegExp: false,
        },
      ],
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { requireDefaultForNonUnion: true },
      ],
      curly: ["error", "all"],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "logical-assignment-operators": "error",
      "no-console": "error",
      "no-else-return": ["error", { allowElseIf: false }],
      "no-implicit-coercion": ["error", { boolean: false }],
      "no-param-reassign": "error",
      "no-restricted-properties": [
        "error",
        { property: "substr", message: "Use .slice()." },
        { property: "substring", message: "Use .slice()." },
        {
          object: "navigator",
          property: "sendBeacon",
          message: "Studio sends no telemetry.",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExportAllDeclaration",
          message: "Use explicit named exports.",
        },
        {
          selector: "ExportNamedDeclaration[declaration=null][source=null]",
          message: "Export the declaration itself.",
        },
        {
          selector: "ImportExpression[source.type!='Literal']",
          message: "Import a fixed module path.",
        },
        {
          selector: "TSEnumDeclaration",
          message: "Use a union of string literals.",
        },
      ],
      "no-useless-assignment": "error",
      "object-shorthand": "error",
      "one-var": ["error", "never"],
      "prefer-object-has-own": "error",
      "prefer-template": "error",
      radix: "error",
      "simple-import-sort/exports": "error",
      "simple-import-sort/imports": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [
      hooks.configs.flat["recommended-latest"],
      reactStrict,
      a11y.configs.strict,
    ],
    languageOptions: { globals: globals.browser },
    rules: {
      ...Object.fromEntries(duplicateHooks.map((rule) => [rule, "off"])),
      "@eslint-react/dom-no-missing-button-type": "error",
      "@eslint-react/no-array-index-key": "error",
      // Strict mode drops the recommended exception for a canvas drawing with role="img".
      "jsx-a11y-x/no-interactive-element-to-noninteractive-role": [
        "error",
        { tr: ["none", "presentation"], canvas: ["img"] },
      ],
      "no-restricted-globals": ["error", ...network(), ...confusing],
    },
  },
  {
    files: ["src/model.ts"],
    rules: {
      "no-restricted-globals": ["error", ...network(["fetch"]), ...confusing],
    },
  },
  {
    files: ["src/**/*.test.{ts,tsx}"],
    extends: [vitest.configs.recommended, testing.configs["flat/react"]],
    settings: { vitest: { typecheck: true } },
    rules: {
      "vitest/consistent-test-it": ["error", { fn: "it" }],
      "vitest/no-disabled-tests": "error",
      "vitest/no-focused-tests": "error",
      "vitest/prefer-each": "error",
      "vitest/prefer-to-be": "error",
      "vitest/prefer-to-have-length": "error",
    },
  },
  {
    files: ["e2e/**/*.ts"],
    extends: [playwright.configs["flat/recommended"]],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["*.{js,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
