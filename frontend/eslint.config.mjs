import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const eslintConfig = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Every <img> in this app shows a session-protected API file (/api/...),
      // a local blob: preview or a data: QR code. next/image cannot optimise
      // those: its optimiser fetches server-side without the user's cookie.
      "@next/next/no-img-element": "off",
    },
  },
];

export default eslintConfig;
