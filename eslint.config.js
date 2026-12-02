import js from "@eslint/js";
import ts from "typescript-eslint";
export default ts.config({ ignores: [".tools/**", "**/dist/**", "**/.next/**", "fixtures/**"] }, js.configs.recommended, ...ts.configs.strict);
