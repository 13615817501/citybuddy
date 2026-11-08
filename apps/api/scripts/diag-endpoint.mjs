/**
 * 一次性诊断 —— 端到端验证 /discovery 端点确实走了三路召回。
 *
 * 起一个假 AI 服务（返回固定意图与理由），再调真实的 /discovery 端点，
 * 检查返回结果里是否带 matchScore / matchReason（说明走了新链路）。
 *
 * 用法：cd apps/api && npx tsx scripts/diag-endpoint.mjs
 */
import { createServer } from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..", "..");

// ---- 假 AI 服务
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const parsed = JSON.parse(body || "{}");
    let payload = {};
    if (req.url.endsWith("/discovery/intent")) {
      payload = {
        intent: {
          categories: ["sports"],
          categoryMode: "all",
          budget_cents: 5000,
        },
        source: "llm",
        degraded: false,
      };
    } else if (req.url.endsWith("/discovery/reason")) {
      const reasons = {};
      for (const c of parsed.candidates ?? []) {
        reasons[c.activity_id] = `${c.title}，符合你的要求`;
      }
      payload = { reasons, summary: "为你找到匹配的活动", degraded: false };
    } else if (req.url.endsWith("/embedding")) {
      payload = { vectors: [[0.01, 0.02]], dim: 1024, model: "stub" };
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  });
});

await new Promise((r) => stub.listen(18123, r));
console.log("假 AI 服务已启动：http://localhost:18123");

process.env.AI_SERVICE_URL = "http://localhost:18123";

const { NestFactory } = await import("@nestjs/core");
const { AppModule } = await import(
  pathToFileURL(join(REPO_ROOT, "apps/api/src/app.module.ts")).href
);

const app = await NestFactory.create(AppModule, { logger: ["error"] });

// 全局前缀必须在 init 之前设置 —— 路由在 init 时就已映射
app.setGlobalPrefix(process.env.API_PREFIX ?? "/api/v1", {
  exclude: ["health", "api/docs"],
});
await app.init();

const server = app.getHttpServer();
await new Promise((r) => server.listen(13999, r));

// 该接口需要鉴权 —— 用真实 JWT 签一个 token
const { JwtService } = await import("@nestjs/jwt");
const jwtSecret = process.env.JWT_SECRET ?? "";
const token = new JwtService({ secret: jwtSecret }).sign(
  { sub: "00000000-0000-4000-8000-000000000099", roles: ["member"] },
  { expiresIn: "15m" },
);

const res = await fetch("http://localhost:13999/api/v1/discovery", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({ query: "周末滨江羽毛球，50元以内，新手友好" }),
});

const body = await res.json();
console.log("\n=== /discovery 响应 ===");
console.log("HTTP", res.status);
console.log("degraded:", body.degraded);
console.log("coldStart:", body.coldStart);
console.log("intent:", JSON.stringify(body.intent));
console.log("summary:", body.summary);
console.log("命中条数:", body.items?.length);
for (const item of (body.items ?? []).slice(0, 5)) {
  console.log(
    `  ${item.matchScore ?? "-"} 分 | ${item.matchReason ?? "(无理由)"} | ${item.title}`,
  );
}

await app.close();
stub.close();
process.exit(0);
