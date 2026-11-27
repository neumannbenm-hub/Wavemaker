import tseslint from "typescript-eslint";

// Shared lint config for packages/* and apps/worker. apps/web has its own (Next.js).
export default tseslint.config(
  { ignores: ["**/node_modules/**", "apps/web/**", "**/database.types.ts", "**/dist/**"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-console": "error", // use createLogger() so logs are redacted
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
);
