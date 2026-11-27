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
    // 本机临时产物（第三方打包文件），不参与 lint
    ".tmp/**",
    ".scratch/**",
    "public/pdfjs/**",
    "public/preview/**",
  ]),
  {
    files: ["src/**/*.{ts,tsx}"],
    // 仅统一封装与 Toaster 可以直接使用 sonner
    ignores: ["src/lib/toast.ts", "src/components/ui/sonner.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "sonner",
              message: '业务提示请从 "@/lib/toast" 导入，直接使用 sonner 会绕过单卡队列，导致提示叠卡。',
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
