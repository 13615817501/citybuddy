import base from "./packages/config/eslint.base.mjs";
import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import vueParser from "vue-eslint-parser";
import vuePlugin from "eslint-plugin-vue";

/**
 * 仓库级 ESLint 扁平配置（flat config）。
 *
 * 为什么放根目录而不是每个包一份：
 *   - 各包的 lint 脚本都以「当前目录」为基准运行，配置若只存在于某个包，
 *     其余包会直接报「找不到 eslint.config」而无法 lint
 *   - 单一来源，避免规则在各包间漂移
 *   - 规则集分层：packages/config/eslint.base.mjs 是跨语言通用规则，
 *     本文件只补充「按文件类型」的语言相关配置
 */

const tsRules = {
  // TS 自带类型检查，无需再重复声明
  "no-undef": "off",
  "@typescript-eslint/no-explicit-any": "error",
  "@typescript-eslint/no-unused-vars": [
    "error",
    { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
  ],
  "@typescript-eslint/ban-ts-comment": "off",
};

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.next/**",
      "**/out/**",
      "**/coverage/**",
      "**/.venv/**",
      // 生成物：由 codegen 产出，不做人工 lint
      "packages/api-client/src/generated/**",
      // Python 应用由 ruff / mypy 负责
      "apps/ai-service/**",
    ],
  },

  // 跨语言通用规则（eslint.base.mjs 导出的是数组，需展开）
  ...base,

  // CLI 脚本与钩子：以 console 输出为正常交互方式
  {
    files: [
      "scripts/**/*.{js,mjs}",
      "packages/api-client/codegen.mjs",
      "**/prisma/seed.ts",
      "**/scripts/**/*.{js,mjs,ts}",
      // 钩子必须用 stdout 传上下文、stderr 传提示，两者都是「正常输出」
      ".claude/hooks/**/*.{js,mjs}",
    ],
    rules: {
      "no-console": "off",
    },
  },

  // Vue 单文件组件
  ...vuePlugin.configs["flat/essential"],
  {
    files: ["**/*.vue"],
    rules: {
      // index.vue 这类单文件名在本项目是刻意的（页面目录约定）
      "vue/multi-word-component-names": "off",
    },
  },

  // TypeScript
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
    },
    rules: {
      ...tsRules,
      // 注：未启用类型感知规则（no-floating-promises 等）——
      // monorepo 下配置 parserOptions.project 成本高、启动慢，
      // 悬空 Promise 由 `tsc --noEmit` 与代码评审兜底。
      "@typescript-eslint/explicit-module-boundary-types": "off",
    },
  },

  // Vue 的 <script setup>（TS）
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tsParser,
        ecmaVersion: "latest",
        sourceType: "module",
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
    },
    rules: tsRules,
  },
];
