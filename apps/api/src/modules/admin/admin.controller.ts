import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Roles } from "../../common/decorators/roles.decorator";
import {
  CurrentUser,
  type AuthUser,
} from "../../common/decorators/current-user.decorator";
import { EmergencyContactDto } from "../emergency-contact/dto/emergency-contact.dto";
import {
  ActivityDto,
  CopywritingRequestDto,
  CopywritingResponseDto,
  CoverUploadUrlRequestDto,
  CoverUploadUrlResponseDto,
} from "../activity/dto/activity.dto";
import { AdjustCreditScoreDto } from "./dto/credit-adjustment.dto";
import {
  AdminCreateActivityDto,
  OfficialActivityStatsDto,
  OfficialHostDto,
} from "./dto/official-activity.dto";
import { AdminService } from "./admin.service";
import {
  AiDebugAiStatusDto,
  AiDebugEvalSnapshotDto,
  AiDebugMatchLogPageDto,
  AiDebugRunRequestDto,
  AiDebugRunResponseDto,
} from "./dto/ai-debug.dto";
import { AdminActivityPageDto } from "./dto/admin-activity.dto";
import { AdminUserPageDto, AdminUserDetailDto } from "./dto/admin-user.dto";
import {
  AdminDashboardDto,
  AdminUserStatsDto,
} from "./dto/admin-dashboard.dto";

/**
 * 查询串里的布尔值 —— 只认 `true` / `false`，其余一律 422。
 *
 * ⚠️ **不静默当成 false**：`?isOfficial=1` 被当成「只看非官方局」的话，
 * 运营看到的是「明明有官方局却一条都没有」—— 这种错最难查。
 */
function parseBooleanQuery(
  value: string | undefined,
  field: string,
): boolean | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new UnprocessableEntityException({
    code: "VALIDATION_ERROR",
    message: `${field} 只接受 true 或 false`,
  });
}

/**
 * 分页参数 —— **查询串是用户可控的**，脏值不能让接口 500。
 *
 * ⚠️ 越界值**夹回**合法区间，而不是报错：
 * `?page=-1` / `?pageSize=9999` 是手滑，不是攻击 —— 报错会让运营以为页面坏了。
 * 区间与契约 `PaginationQuerySchema` 一致（页码 ≥ 1、每页 1–100 条）。
 */
function parsePageQuery(
  page: string | undefined,
  pageSize: string | undefined,
): { page: number; pageSize: number } {
  const parsedPage = Number.parseInt(page ?? "", 10);
  const parsedSize = Number.parseInt(pageSize ?? "", 10);
  return {
    page: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
    pageSize:
      Number.isFinite(parsedSize) && parsedSize >= 1
        ? Math.min(parsedSize, 100)
        : 20,
  };
}

@ApiTags("admin")
@ApiBearerAuth()
@Roles("operator", "admin")
@Controller("admin")
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get("dashboard")
  @ApiOperation({
    summary:
      "数据看板：日活、发布量、AI 匹配成功率与降级率 + 近 30 天趋势 + 品类分布",
  })
  @ApiOkResponse({
    description: "看板聚合（含近 30 天趋势与品类分布）",
    type: AdminDashboardDto,
  })
  dashboard() {
    return this.adminService.dashboard();
  }

  @Get("activities")
  @ApiOperation({
    summary: "活动审核列表（强制分页）—— 返回 { list, total }",
  })
  @ApiOkResponse({
    description: "活动列表的一页与总条数",
    type: AdminActivityPageDto,
  })
  listActivities(
    @Query("status") status?: string,
    @Query("isOfficial") isOfficial?: string,
    @Query("page") page = 1,
    @Query("pageSize") pageSize = 20,
  ) {
    return this.adminService.listActivities(
      status,
      parseBooleanQuery(isOfficial, "isOfficial"),
      Math.max(1, Number(page) || 1),
      Math.min(100, Math.max(1, Number(pageSize) || 20)),
    );
  }

  /**
   * 官方发布身份列表 —— B 端发布页那个身份选择器的数据源（0007c）。
   *
   * ⚠️ **可能返回空数组**：那是「没有可用官方身份」的真实状态，不是错误。
   * 前端据此进入空态并禁用发布，而不是补几张假身份卡凑数。
   */
  @Get("official-hosts")
  @ApiOperation({ summary: "官方发布身份列表（已封禁的不返回）" })
  @ApiOkResponse({
    description: "官方发布身份",
    type: OfficialHostDto,
    isArray: true,
  })
  listOfficialHosts() {
    return this.adminService.listOfficialHosts();
  }

  /**
   * 官方种子池统计（0007c）。
   *
   * ⚠️ **只有两项** —— 设计稿右栏另外三项（平均满员耗时 / 带动真实新用户 /
   * 成局转化健康度）库里算不出来，不返回也不显示。不编数字是硬规矩。
   */
  @Get("official-activities/stats")
  @ApiOperation({
    summary: "官方种子池统计：进行中官方局数 + 今日新增官方局数",
  })
  @ApiOkResponse({
    description: "官方种子池统计",
    type: OfficialActivityStatsDto,
  })
  officialActivityStats() {
    return this.adminService.officialActivityStats();
  }

  /**
   * 发布官方活动（0007c）。
   *
   * ⚠️ **声明在 `activities/:id/*` 之前** —— NestJS 按声明顺序匹配路由，
   * 字面量段要先于参数段，否则 `cover-upload-url` 会被当成 `:id` 吃掉。
   */
  @Post("activities/cover-upload-url")
  @ApiOperation({
    summary: "官方活动封面图直传地址（归属登记到当前运营账号）",
  })
  @ApiOkResponse({
    description: "封面图上传地址",
    type: CoverUploadUrlResponseDto,
  })
  officialCoverUploadUrl(
    @CurrentUser() user: AuthUser,
    @Body() dto: CoverUploadUrlRequestDto,
  ) {
    return this.adminService.officialCoverUploadUrl(user.id, dto);
  }

  /**
   * 官方活动的 AI 帮写 —— 转调 C 端同一个 service。
   *
   * ⚠️ **返回形状原样透传**（含 `engine` 与 `degraded`）：帮写失败时返回的是
   * 运营自己填的内容，前端据 `degraded` 提示「生成失败」，
   * 而不是把回显当成生成结果。
   */
  @Post("activities/copywriting")
  @ApiOperation({ summary: "官方活动 AI 帮写（失败时回显运营已填内容）" })
  @ApiOkResponse({ description: "帮写结果", type: CopywritingResponseDto })
  officialCopywriting(@Body() dto: CopywritingRequestDto) {
    return this.adminService.officialCopywriting(dto);
  }

  @Post("activities")
  @ApiOperation({
    summary: "发布官方活动（isOfficial 由服务端强制；可存草稿或直接上线）",
  })
  @ApiOkResponse({ description: "发布成功的活动", type: ActivityDto })
  createOfficialActivity(
    @CurrentUser() user: AuthUser,
    @Body() dto: AdminCreateActivityDto,
  ) {
    return this.adminService.createOfficialActivity(user.id, dto);
  }

  @Post("activities/:id/publish")
  @ApiOperation({
    summary: "把草稿发布上线（非草稿 422；开始时间已过 422）",
  })
  publishOfficialActivity(@Param("id") id: string) {
    return this.adminService.publishOfficialActivity(id);
  }

  @Post("activities/:id/offline")
  @ApiOperation({ summary: "强制下架违规活动" })
  offlineActivity(@Param("id") id: string, @Body() body: { reason?: string }) {
    return this.adminService.offlineActivity(id, body?.reason);
  }

  /**
   * **恢复上架**（0010a）—— 把被强制下架的活动放回「报名中」。
   *
   * ⚠️ 非 OFFLINE 状态 → 422 `VALIDATION_ERROR`（别把已结束的活动复活）。
   */
  @Post("activities/:id/restore")
  @ApiOperation({ summary: "恢复上架（仅限被强制下架的活动）" })
  restoreActivity(@Param("id") id: string) {
    return this.adminService.restoreActivity(id);
  }

  @Get("users")
  @ApiOperation({
    summary: "用户管理列表（分页：page / pageSize / keyword）",
  })
  @ApiOkResponse({
    description: "当前页用户与过滤后的总数",
    type: AdminUserPageDto,
  })
  listUsers(
    @Query("keyword") keyword?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    const parsed = parsePageQuery(page, pageSize);
    return this.adminService.listUsers(keyword, parsed.page, parsed.pageSize);
  }

  /**
   * 用户统计（0011）—— 用户页顶部那两张卡的数据源。
   *
   * ⚠️ **独立端点，不并进 `GET /admin/users`** ——
   * 把裸数组改成 `{ list, total }` 是**破坏性**变更，
   * 而用户列表迟早要分页（主规格「B 端列表强制分页」的既有欠账），
   * 那时响应形状反正要改；现在把 stats 塞进去等于提前撞车。
   *
   * ⚠️ **同一个运营角色守卫**（类上的 `@Roles("operator", "admin")`）——
   * 未登录 401、非运营 403，与其它 admin 端点一致。
   */
  @Get("users/stats")
  @ApiOperation({
    summary: "用户统计：注册用户总数 + 平均信用分（空库平均分为 null）",
  })
  @ApiOkResponse({
    description: "用户总数与平均信用分",
    type: AdminUserStatsDto,
  })
  userStats() {
    return this.adminService.userStats();
  }

  /**
   * 用户详情（B 端「详情」抽屉）—— **基础信息 + 信用纠偏记录**。
   *
   * ⚠️ **只读**：纠偏走 `POST users/:id/credit-score`，这里一个字节都不改。
   *
   * ⚠️ **声明顺序要紧** —— 必须排在 `GET users/stats` **之后**：
   * Nest 按声明顺序匹配路由，`users/:id` 抢在前面会把 `users/stats`
   * 当成「用户 ID = stats」。
   */
  @Get("users/:id")
  @ApiOperation({
    summary: "用户详情（基础信息 + 信用纠偏记录；手机号仍是掩码）",
  })
  @ApiOkResponse({
    description: "用户基础信息与全部信用纠偏记录（新的在前）",
    type: AdminUserDetailDto,
  })
  userDetail(@Param("id") id: string) {
    return this.adminService.userDetail(id);
  }

  @Post("users/:id/ban")
  @ApiOperation({ summary: "封禁用户" })
  banUser(@Param("id") id: string, @Body() body: { until?: string }) {
    return this.adminService.banUser(
      id,
      body?.until ? new Date(body.until) : undefined,
    );
  }

  /**
   * 解封 —— `BANNED` → `ACTIVE`。
   *
   * ⚠️ **必须有这个端点**：此前只有「封禁」没有「解封」，
   * 运营封错一个人就**永远回不来**（只能改库）—— 那不是闭环。
   */
  @Post("users/:id/unban")
  @ApiOperation({ summary: "解封用户（恢复登录、报名与发局权限）" })
  unbanUser(@Param("id") id: string) {
    return this.adminService.unbanUser(id);
  }

  /**
   * 人工纠偏 —— **按绝对值调整，带有效期**（主规格 T1）。
   *
   * ⚠️ 入参语义在 0006c 变过：`{ delta, reason }` → `{ score, reason, expiresInDays? }`。
   * `apps/admin`（B 端）目前没有调用这个接口（页面归 `0007`），
   * 所以没有兼容期问题 —— 但**实现前要先确认 B 端确实没在用**。
   */
  @Post("users/:id/credit-score")
  @ApiOperation({
    summary: "调整信用分（绝对值 + 原因 + 有效期；过期后回归自动算分）",
  })
  adjustCreditScore(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: AdjustCreditScoreDto,
  ) {
    return this.adminService.adjustCreditScore(
      id,
      dto.score,
      dto.reason,
      user.id,
      dto.expiresInDays,
    );
  }

  @Get("users/:userId/emergency-contact")
  @ApiOperation({
    summary: "按用户查询紧急联系人（平台可见；仅本人与平台可查）",
  })
  @ApiOkResponse({ description: "紧急联系人", type: EmergencyContactDto })
  emergencyContact(@Param("userId") userId: string) {
    return this.adminService.emergencyContact(userId);
  }

  @Get("reports")
  @ApiOperation({ summary: "举报列表" })
  listReports(@Query("status") status?: string) {
    return this.adminService.listReports(status);
  }

  @Post("reports/:id/resolve")
  @ApiOperation({ summary: "处理举报" })
  resolveReport(
    @Param("id") id: string,
    @Body() body: { resolution?: string },
  ) {
    return this.adminService.resolveReport(id, body?.resolution);
  }

  @Get("sensitive-words")
  @ApiOperation({ summary: "敏感词库" })
  listSensitiveWords() {
    return this.adminService.listSensitiveWords();
  }

  @Post("sensitive-words")
  @ApiOperation({ summary: "新增敏感词（已存在则重新启用）" })
  addSensitiveWord(@Body() body: { word: string; category: string }) {
    return this.adminService.addSensitiveWord(body.word, body.category);
  }

  @Patch("sensitive-words/:id")
  @ApiOperation({
    summary: "停用 / 启用敏感词（软禁用；停用后立刻不再触发拦截）",
  })
  setSensitiveWordEnabled(
    @Param("id") id: string,
    @Body() body: { enabled: boolean },
  ) {
    return this.adminService.setSensitiveWordEnabled(id, body.enabled);
  }

  @Get("ai-debug")
  @ApiOperation({ summary: "AI 调试台：最近的匹配日志（最近 20 条）" })
  aiDebug(@Query("query") query = "") {
    return this.adminService.aiDebug(query);
  }

  /**
   * 匹配记录的**分页查询**（0010a 历史抽屉用）。
   *
   * ⚠️ 分页在数据库里做 —— 匹配记录会一直增长。
   */
  @Get("ai-debug/history")
  @ApiOperation({ summary: "AI 调试台：匹配记录（分页 + 搜索）" })
  @ApiOkResponse({
    description: "匹配记录的一页",
    type: AiDebugMatchLogPageDto,
  })
  aiDebugHistory(
    @Query("query") query = "",
    @Query("page") page = 1,
    @Query("pageSize") pageSize = 20,
  ) {
    const safePage = Math.max(1, Number(page) || 1);
    const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 20));
    return this.adminService.aiDebugHistory(query, safePage, safePageSize);
  }

  /**
   * AI 微服务**是否连通**（0010a 顶部警告条用）。
   *
   * ⚠️ 真实探测（打 AI 服务的 `/health`），不是猜的。
   */
  @Get("ai-debug/ai-status")
  @ApiOperation({ summary: "AI 调试台：AI 微服务连通状态" })
  @ApiOkResponse({
    description: "AI 服务是否可用",
    type: AiDebugAiStatusDto,
  })
  aiDebugAiStatus() {
    return this.adminService.aiDebugAiStatus();
  }

  /**
   * 调试台**试跑**（0010a）。
   *
   * ⚠️ 用 `POST` 只是因为查询词放 body（避免 URL 编码与访问日志里留下查询词）——
   * **它没有任何副作用**：不写匹配日志、不消耗限流额度、不带用户上下文。
   */
  @Post("ai-debug/run")
  @ApiOperation({
    summary: "AI 调试台：输入 Query 试跑，返回意图、各路召回、融合分与理由",
  })
  @ApiOkResponse({
    description: "本次试跑的可解释明细",
    type: AiDebugRunResponseDto,
  })
  aiDebugRun(@Body() body: AiDebugRunRequestDto) {
    return this.adminService.aiDebugRun(body.query, body.limit);
  }

  /**
   * 调试台的检索评测快照 —— 读 `evals/results/` 里最新的一份。
   *
   * ⚠️ 读不到时返回 `null`（前端整块不显示），不是错误。
   */
  @Get("ai-debug/eval")
  @ApiOperation({ summary: "AI 调试台：最近的检索评测快照（读不到为 null）" })
  @ApiOkResponse({
    description: "评测快照；没有可读快照时为 null",
    type: AiDebugEvalSnapshotDto,
  })
  aiDebugEval() {
    return this.adminService.aiDebugEval();
  }
}
