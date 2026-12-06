import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Playwright output (the HTML report ships bundled scripts).
    "playwright-report/**",
    "test-results/**",
    // Vendored React Bits components (shadcn registry): kept close to upstream so they can be
    // updated; typechecked, but not held to the React compiler lint rules. Our wrappers in
    // src/components/motion are linted as usual.
    "src/components/bits/**",
  ]),
]);

export default eslintConfig;
