# ---- 构建阶段 ----
FROM node:22-alpine AS builder

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml* ./
COPY pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/
COPY packages/config/package.json ./packages/config/

RUN pnpm install --frozen-lockfile --filter @citybuddy/api...

COPY apps/api ./apps/api
COPY packages ./packages

RUN pnpm --filter @citybuddy/api prisma:generate \
 && pnpm --filter @citybuddy/api build

# ---- 运行阶段 ----
FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

RUN corepack enable && addgroup -S app && adduser -S app -G app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/packages/shared ./packages/shared

USER app
EXPOSE 3000

# 产物镜像 monorepo 结构（见 apps/api/tsconfig.json 的 rootDir 注释）
CMD ["node", "apps/api/dist/apps/api/src/main.js"]
