import js from "@eslint/js";
import ts from "typescript-eslint";
export default ts.config({ ignores: [".tools/**", "**/dist/**", "**/.next/**", "fixtures/**", "apps/web/public/**", "**/next-env.d.ts"] }, js.configs.recommended, ...ts.configs.strict, { files: ["**/*.mjs"], languageOptions: { globals: { process: "readonly", setTimeout: "readonly", fetch: "readonly", AbortSignal: "readonly", console: "readonly" } } });
