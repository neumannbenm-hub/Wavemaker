import next from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...next,
  ...nextTs,
  { ignores: [".next/**", "next-env.d.ts", "playwright-report/**", "test-results/**"] },
  {
    rules: {
      // Hard rule 11: service/secret keys stay server-only.
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.object.name='process'][property.name=/SECRET|SERVICE_ROLE|DATABASE_URL|XAI|TWILIO/]",
          message: "Secret environment variables may only be read in src/lib/server/env.ts.",
        },
      ],
    },
  },
  { files: ["src/lib/server/env.ts", "playwright.config.ts", "e2e/**"], rules: { "no-restricted-syntax": "off" } },
];

export default config;
