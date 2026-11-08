const fs = require('fs');
const path = require('path');

/**
 * Jest 配置 —— 必须显式指定 ts-jest，否则默认走 babel，解析不了 TS 语法。
 *
 * 关于 Prisma client 的路径解析：
 * `@prisma/client/index.js` 内部是 `require('.prisma/client/default')`。
 * Node 会把 `.prisma/client/default` 当成【包名】而不是相对路径，
 * 因此在 pnpm 的符号链接布局下 jest 找不到它（报 Cannot find module）。
 * 解决办法是运行时解析出真实路径再映射过去 —— 不能写死，
 * 因为 pnpm store 目录名里带内容哈希。
 */
const prismaPackageDir = fs.realpathSync(
  path.dirname(require.resolve('@prisma/client/package.json')),
);
// 生成的客户端位于 <node_modules>/.prisma/client —— 相对 @prisma/client 要上两级
const prismaGeneratedEntry = path.resolve(
  prismaPackageDir,
  '..',
  '..',
  '.prisma',
  'client',
  'default.js',
);
// jest 的 moduleNameMapper 目标路径需用正斜杠，Windows 的反斜杠无法解析
const toPosix = (p) => p.replace(/\\/g, '/');

module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  moduleNameMapper: {
    '^@prisma/client$': toPosix(path.join(prismaPackageDir, 'index.js')),
    '^\\.prisma/client/default$': toPosix(prismaGeneratedEntry),
    '^\\.prisma/client$': toPosix(
      path.resolve(prismaPackageDir, '..', '..', '.prisma', 'client', 'index.js'),
    ),
  },
  collectCoverageFrom: ['src/**/*.(t|j)s', '!src/**/*.module.ts', '!src/main.ts'],
  coverageDirectory: '../../coverage/apps-api',
  testEnvironment: 'node',
};
