import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Activity, HostContact } from "@citybuddy/shared";
import { AiServiceClient } from "../../common/ai/ai-service.client";
import { SecretCryptoService } from "../../common/crypto/secret-crypto.service";
import {
  COVER_CONTENT_TYPES,
  COVER_MAX_BYTES,
} from "../../common/constants/cover-content-types";
import { coverUrlOf, isCoverKey } from "../../common/constants/cover-keys";
import { ModerationService } from "../moderation/moderation.service";
import { matchSensitiveWords } from "../moderation/sensitive-words";
import { StorageService } from "../storage/storage.service";
import { ActivityFeedbackRepository } from "../activity-feedback/activity-feedback.repository";
import { CreditService } from "../activity-feedback/credit.service";
import { ActivityRepository, type ActivityRow } from "./activity.repository";
import { cityCodeOf, districtCodeOfInCity } from "../../common/geo/districts";
import { EmbeddingService } from "./embedding.service";
import type {
  ActivityQueryDto,
  CancelActivityDto,
  CopywritingRequestDto,
  CopywritingResponseDto,
  CoverUploadUrlRequestDto,
  CreateActivityDto,
} from "./dto/activity.dto";

/**
 * 整次发布共享的**合规判定预算**（毫秒）。
 *
 * 比找局链路的 5 秒宽 —— 发局是低频写操作，用户正在等表单提交，
 * 多等几秒比「AI 抖动一下就误判」划算。
 * 预算耗尽后语义判定按降级处理（规则层结论仍然有效）。
 */
const PUBLISH_MODERATION_BUDGET_MS = 20000;

/**
 * 团长自填的**自由文本字段** —— 都会被展示给**其他用户**，所以都要过规则层。
 *
 * 为什么单独判一次（不并进 `checkText`）：
 * - 它们会被展示出来，团长在里面写微信号 / 手机号，就等于用平台自己的版面
 *   给站外引流 —— 撞 PRD §6「绝对禁止明文展示个人微信号或二维码」的红线；
 * - 规则层（本地、确定性）恰好覆盖这一类：`CONTACT_PATTERNS` 的联系方式形态
 *   + `HARD_BLOCKED_WORDS` 的硬命中词。
 *
 * 为什么**不**进 AI 语义层：语义层判的是招嫖 / 赌博的**变体**（绕词），
 * 对这几个 ≤200 字的短字段收益低；走语义层还要改 ai-service 的
 * `TextModerationRequest` 契约与 prompt 版本（本轮不碰 AI）。
 *
 * ⚠️ `venueNotes` / `equipmentNotes` 是 `0008b` 加的，当时**漏了**这道检查 ——
 * 它们是老字段不代表能当绕过风控的后门，所以和 `meetingFeature` 一起补齐。
 */
const HOST_FREE_TEXT_FIELDS = [
  { key: "venueNotes", label: "场地设施说明" },
  { key: "equipmentNotes", label: "装备清单" },
  { key: "meetingFeature", label: "集合特征" },
] as const;

/**
 * AI 帮写的超时（毫秒）。
 *
 * 比判定更宽 —— 帮写要生成一整段文案，模型慢是常态
 * （实测上游一次调用 6.7–30 秒不等，取决于它思考多久）；
 * 超时后回显用户输入（规格要求），不会丢内容。
 */
const COPYWRITING_TIMEOUT_MS = 30000;

/** 映射成对外活动时的可选项。 */
export interface ToActivityOptions {
  /** 判定「进行中 / 已结束」的基准时刻，默认现在 */
  now?: Date;
  /** 公开访问地址前缀（含桶名）—— 给了就用它从 coverKey 现算封面图地址 */
  publicBaseUrl?: string;
  /**
   * 团长的评价汇总 —— **由调用方查好后传进来**。
   *
   * 缺省即「暂无评价」（`average: null`、`count: 0`）——
   * 缺省值与「真的没有评价」是同一个意思，**不编造数值**。
   */
  hostRating?: { average: number | null; count: number };
  /**
   * 团长的**有效信用分**（人工纠偏有效期内是调整值）——
   * 缺省时用库里那一列（自动算分）。
   */
  hostCreditScore?: number;
}

/**
 * 算出活动的**对外状态**。
 *
 * 「进行中 / 已结束」是**时间的函数** —— 在读取时算出来，
 * **不落库、不靠定时任务刷新**（主规格 P5 的 Scenario 明写「状态判定不依赖定时任务」：
 * 系统停机期间活动也该正确显示为进行中 / 已结束）。
 *
 * 「已取消 / 已下架」是活动**自身携带的**、不会因时间推移而改变的状态，
 * 所以它们**优先于**时间判定 —— 活动在开始前被取消了，到点后它仍然是「已取消」。
 *
 * 库里永远不会出现 `ONGOING` / `COMPLETED`：状态不落库，只有时刻落库（`ends_at`）。
 */
export function deriveActivityStatus(
  row: Pick<ActivityRow, "status" | "scheduledAt" | "endsAt">,
  now: Date = new Date(),
): Activity["status"] {
  if (row.status === "CANCELLED") return "cancelled";
  if (row.status === "OFFLINE") return "offline";
  const at = now.getTime();
  if (at >= row.endsAt.getTime()) return "completed";
  if (at >= row.scheduledAt.getTime()) return "ongoing";
  return row.status.toLowerCase() as Activity["status"];
}

/** 把 Prisma 行映射成跨端契约类型（snake_case → camelCase 只发生在这里）。 */ export function toActivity(
  row: ActivityRow,
  options: ToActivityOptions = {},
): Activity {
  const now = options.now ?? new Date();
  // 封面图地址**现算**：公开地址会随部署变化（本地端口 → 生产域名/CDN），
  // 对象 key 不会 —— 库里存 key、地址现算，换地址不用改库。
  const coverUrl =
    options.publicBaseUrl && row.coverKey
      ? coverUrlOf(options.publicBaseUrl, row.coverKey)
      : row.coverUrl;
  return {
    id: row.id,
    hostId: row.hostId,
    hostNickname: row.host.nickname,
    // 团长的头像 —— 没有上传过就是 null（前端退回首字徽章）
    hostAvatarUrl: row.host.avatarUrl ?? null,
    hostCreditScore: options.hostCreditScore ?? row.host.creditScore,
    // 团长的评价汇总 —— 缺省即「暂无评价」（null 而不是 0）
    hostRatingAverage: options.hostRating?.average ?? null,
    hostRatingCount: options.hostRating?.count ?? 0,
    isOfficial: row.isOfficial,
    title: row.title,
    coverUrl,
    description: row.description,
    category: row.category.toLowerCase() as Activity["category"],
    tags: row.tags,
    city: row.city,
    district: row.district,
    cityCode: row.cityCode,
    districtCode: row.districtCode,
    address: row.address,
    // 场地设施说明 / 装备清单 / 集合特征 —— 团长写的，没写就是 null（不编）
    venueNotes: row.venueNotes ?? null,
    equipmentNotes: row.equipmentNotes ?? null,
    meetingFeature: row.meetingFeature ?? null,
    // ⚠️ **null 要保持 null** —— `Number(null)` 是 0，
    // 那会把「没坐标」说成「在赤道上」（0,0 是几内亚湾外海！）。
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    scheduledAt: row.scheduledAt.toISOString(),
    durationMinutes: row.durationMinutes,
    capacity: row.capacity,
    enrolledCount: row.enrolledCount,
    feeMode: row.feeMode.toLowerCase() as Activity["feeMode"],
    feeCents: row.feeCents,
    status: deriveActivityStatus(row, now),
    aiSummary: row.aiSummary,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * 发布活动的可选项（0007c）—— **只有 B 端发布官方活动时会传**。
 *
 * 每一项的默认值都等于 C 端发局的现有行为，所以 `create()` 的 C 端调用点
 * 一行都不用改（`activity.service.spec.ts` 原样全绿就是这条的机械证明）。
 *
 * ⚠️ **官方发布与普通发布的差异只有这三点** —— 校验、合规检测、加密、
 * embedding 全部共用同一条链路。刻意不在 `AdminService` 里另写一份发布逻辑：
 * 复制一遍就是第二个事实源，以后改合规规则要记得改两处，
 * 漏一处就是「官方局绕过风控」（既有红线：存量字段不是后门）。
 */
export interface CreateActivityOptions {
  /**
   * 封面图归属校验的主体 —— 缺省就是 `hostId`。
   *
   * B 端发布官方活动时两者不是同一行：**上传的人是运营账号，活动的 host 是官方身份**。
   * `cover_uploads` 记的语义本来就是「谁签发的这个 key」，所以登记到签发者（运营账号）
   * 最符合原意，护栏强度也不变：A 运营签发的 key 由 B 运营发布 → 422。
   */
  coverOwnerId?: string;
  /** 是否标记为官方活动 —— B 端强制 `true`，C 端恒为 `false` */
  isOfficial?: boolean;
  /** 初始状态 —— 只允许「草稿」与「直接上线」两种 */
  status?: "draft" | "open";
}

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);

  constructor(
    private readonly repository: ActivityRepository,
    private readonly storage: StorageService,
    private readonly moderation: ModerationService,
    private readonly ai: AiServiceClient,
    /** 团长联系方式的加解密入口（主密钥的持有者） */
    private readonly crypto: SecretCryptoService,
    /**
     * 向量化是可选依赖：活动发布不依赖它（规格要求 embedding 失败不能影响发布），
     * 因此用 @Optional() 让本服务在没装向量化能力的部署下也能工作。
     *
     * ⚠️ 类型写成 `| undefined` 而不是 `?` —— 可选参数不能排在必选参数后面。
     */
    @Optional() private readonly embedding: EmbeddingService | undefined,
    /** 评价汇总 —— 活动详情要展示团长的评价均分与条数 */
    private readonly feedbackRepository: ActivityFeedbackRepository,
    /** 有效信用分（人工纠偏有效期内优先） */
    private readonly creditService: CreditService,
  ) {}

  async list(query: ActivityQueryDto): Promise<{
    items: Activity[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    const { rows, total } = await this.repository.findMany(query);
    const now = new Date();
    const publicBaseUrl = this.storage.publicBaseUrl;
    // 评价汇总与有效信用分**一次查完**，不按活动循环查（列表里 N 个团长 = N+1 次查询）
    const hostIds = [...new Set(rows.map((row) => row.hostId))];
    const [ratings, credits] = await Promise.all([
      this.feedbackRepository.statsOfMany(hostIds),
      this.creditService.effectiveScores(hostIds),
    ]);
    return {
      items: rows.map((row) =>
        toActivity(row, {
          now,
          publicBaseUrl,
          hostRating: ratings.get(row.hostId),
          hostCreditScore: credits.get(row.hostId),
        }),
      ),
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      total,
    };
  }

  /**
   * 我发起的活动列表 —— 从令牌取 userId，不含已取消，按创建时间倒序。
   *
   * 状态判定：已结束的活动（endsAt <= now）也纳入，因为「我发起的」要展示全部历史。
   */
  async hostedByMe(userId: string): Promise<{
    items: Activity[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    const { rows, total } = await this.repository.findHostedByMe(userId);
    const now = new Date();
    const publicBaseUrl = this.storage.publicBaseUrl;
    const [rating, creditScore] = await Promise.all([
      this.feedbackRepository.statsOf(userId),
      this.creditService.effectiveScore(userId),
    ]);
    return {
      items: rows.map((row) =>
        toActivity(row, {
          now,
          publicBaseUrl,
          hostRating: { average: rating.average, count: rating.count },
          hostCreditScore: creditScore,
        }),
      ),
      page: 1,
      pageSize: total,
      total,
    };
  }

  async detail(id: string): Promise<Activity> {
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在或已下架",
      });
    }
    const [rating, creditScore] = await Promise.all([
      this.feedbackRepository.statsOf(row.hostId),
      this.creditService.effectiveScore(row.hostId),
    ]);
    return toActivity(row, {
      publicBaseUrl: this.storage.publicBaseUrl,
      hostRating: { average: rating.average, count: rating.count },
      hostCreditScore: creditScore,
    });
  }

  /**
   * 取该活动的团长联系方式 —— **只有该活动的未取消报名者能拿到**。
   *
   * ⚠️ **为什么是独立端点而不是活动详情的一部分**：
   * `GET /activities/{id}` 对**所有登录用户**开放 ——
   * 把手机号放进详情就等于发给未报名者（违反 `enrollment` 的可见性约束）。
   *
   * ⚠️ **解密失败降级为 `phone: null`，绝不抛 500**：
   * 密钥轮换后旧密文解不开，那是**运维事件**（要告警、要轮换），
   * 不是用户事件 —— 对用户来说「联系不上团长」是合理的降级，
   * 而 500 会把整页报名结果打断。
   * 可观测性靠**日志**（含活动 id，**不含**手机号），不靠给用户报错。
   */
  async hostContact(activityId: string, userId: string): Promise<HostContact> {
    const row = await this.repository.findHostContactFor(activityId, userId);
    if (!row) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (!row.enrolled) {
      throw new ForbiddenException({
        code: "ACTIVITY_NOT_ENROLLED",
        message: "报名该活动后才能查看团长联系方式",
      });
    }
    // 团长没填 → 本来就没有
    if (!row.hostContactPhone) return { phone: null };

    try {
      return { phone: this.crypto.decryptHostContact(row.hostContactPhone) };
    } catch (error: unknown) {
      // ⚠️ **不把异常抛出去**（见方法注释）—— 降级成「尚未提供」。
      // 日志里**不写手机号**，只写活动 id（够运维定位是哪个活动）。
      this.logger.error(
        `host-contact-decrypt-failed activityId=${activityId} ` +
          `reason=${error instanceof Error ? error.message : String(error)}`,
      );
      return { phone: null };
    }
  }

  /**
   * 签发封面图上传地址。
   *
   * **文件流不经过业务后端** —— 这里只返回一个有时效的 PUT 地址，
   * 客户端把文件直传对象存储，再把对象 key 回传给发局接口。
   *
   * ⚠️ **顺手记一条归属**（技术债 ⑰）：key 的格式里带不出归属，
   * 所以要把「这个 key 是这个人签发的」记下来 ——
   * 发局时据此校验，防止把别人已上传的 key 挂到自己的活动上。
   */
  async createCoverUploadUrl(
    userId: string,
    dto: CoverUploadUrlRequestDto,
  ): Promise<{
    uploadUrl: string;
    coverKey: string;
    coverUrl: string;
    expiresIn: number;
  }> {
    if (!(COVER_CONTENT_TYPES as readonly string[]).includes(dto.contentType)) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: `封面图仅支持 ${COVER_CONTENT_TYPES.join("、")}`,
      });
    }
    if (dto.size > COVER_MAX_BYTES) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: `封面图不能超过 ${Math.floor(COVER_MAX_BYTES / 1024 / 1024)} MB`,
      });
    }
    const result = await this.storage.createCoverUploadUrl({
      fileName: dto.fileName,
      contentType: dto.contentType,
    });
    // ⚠️ 归属登记失败**不阻断签发** —— 上传地址本身是有时效的，
    // 拿不到地址比登记不上更糟（而且真出问题时会由发局时的校验挡住）。
    try {
      await this.repository.recordCoverUpload(result.coverKey, userId);
    } catch (error: unknown) {
      this.logger.error(
        `cover-upload-record-failed coverKey=${result.coverKey} ` +
          `reason=${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return result;
  }

  async create(
    hostId: string,
    dto: CreateActivityDto,
    options: CreateActivityOptions = {},
  ): Promise<Activity> {
    // 错误码按 docs/api/README.md 的错误码表来：
    // 参数类 → 422 VALIDATION_ERROR；「开始时间已过」是业务规则 → 422 ACTIVITY_ALREADY_STARTED。
    // （之前这里抛的是 BadRequestException = 400，与错误码表对不上。）
    //
    // ⚠️ **标题先 trim 再判空**：`@MinLength(1)` 只看长度，
    // `"   "`（三个空格）会被当成有效标题放行（技术债 ⑯）。
    const title = dto.title.trim();
    if (!title) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "活动主题不能为空",
      });
    }
    // ---- 团长联系方式：**必填**（0013）
    //
    // ⚠️ **为什么 service 层也要判一遍**：参数校验管道（`ValidationPipe`）
    // 已经会拦「缺字段/格式不对」，但那只是**HTTP 边界**；
    // service 是 C 端发局与 B 端官方发局**共用的那条链路**，
    // 在这里再判一次 ⇒ 任何调用方（将来若有内部调用方）都绕不过去。
    // ⚠️ **不加密空串**：缺失就是缺失，不该落一个空值进库。
    if (!dto.hostContactPhone?.trim()) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "团长联系方式不能为空",
        details: [
          { field: "hostContactPhone", constraints: ["团长联系方式为必填项"] },
        ],
      });
    }
    if (new Date(dto.scheduledAt).getTime() <= Date.now()) {
      throw new UnprocessableEntityException({
        code: "ACTIVITY_ALREADY_STARTED",
        message: "活动开始时间必须晚于当前时间",
      });
    }
    if (dto.feeMode === "fixed" && (dto.feeCents ?? 0) <= 0) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "固定费用模式必须填写费用金额",
      });
    }
    // ---- 活动区域：**必须在所选城市内能解析出区编码**（0013）
    //
    // ⚠️ **为什么只查非空不够**：契约里的区是**名字**，而上海有「浦东滨江」「徐汇滨江」
    // （地名）、杭州有行政区「滨江」⇒ 只查非空的话，
    // `city=上海 + district=滨江` 会被解析成 null ⇒ **记下区名却没有区编码**，
    // 结构过滤（城市 + 区域）随即把这条活动滤掉 —— 正是 0012 修过的那个坑换个方向回来。
    //
    // ⚠️ **解析不出就拒绝发布**，不静默降级成「无区域的活动」：
    // 写侧的用户明确选了一个地段，放宽等于把用户的选择丢掉。
    // （检索侧那条「解析不出就丢掉区约束」的降级是给**候选召回**用的，不是给写侧用的。）
    const district = dto.district?.trim() ?? "";
    const cityCode = cityCodeOf(dto.city);
    if (!districtCodeOfInCity(district, cityCode)) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "活动区域不合法",
        details: [
          {
            field: "district",
            constraints: ["活动区域不在所选城市的可选范围内"],
          },
        ],
      });
    }

    const coverKey = dto.coverKey?.trim() ? dto.coverKey.trim() : null;
    if (coverKey && !isCoverKey(coverKey)) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "封面图对象标识不合法",
      });
    }
    // ⚠️ **归属校验**（技术债 ⑰）：只验格式不够 ——
    // 否则可以把**别人已上传的** key 挂到自己的活动上。
    // 查无此 key 也算不通过（只有本次登录用户自己签发过的才算）。
    //
    // ⚠️ **校验的主体是「签发这个 key 的人」，不一定等于 host**（0007c）：
    // B 端发布官方活动时，上传的是运营账号、host 是官方身份。
    // 所以这里用 coverOwnerId（缺省回落到 hostId，C 端行为不变）。
    const coverOwnerId = options.coverOwnerId ?? hostId;
    if (
      coverKey &&
      !(await this.repository.isCoverKeyOwnedBy(coverKey, coverOwnerId))
    ) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "封面图对象标识不合法",
      });
    }
    const coverUrl = coverKey ? this.storage.publicUrlOf(coverKey) : null;

    // ---- 团长联系方式：**先加密**，再交给仓库（仓库只见密文）
    //
    // ⚠️ **它不进合规规则层**（也不进 AI 语义层）：
    // 规则层里有手机号形态的检测规则（`matchSensitiveWords` 命中 `1[3-9]\d{9}`），
    // 它若也过那一层，**每个合法号码都会被当成「引流内容」拒掉** ——
    // 团长根本发不出带手机号的局。
    // 它与 `HOST_FREE_TEXT_FIELDS` 那三个字段的**形态不同**：
    // 那三个是「要被展示给别人的自由文本」，这个是「平台批准的联系方式字段」。
    const hostContactPhone = dto.hostContactPhone?.trim()
      ? this.crypto.encryptHostContact(dto.hostContactPhone.trim())
      : null;

    // ---- 合规检测：**在创建活动之前**跑，命中即拒（活动不落库）
    //
    // 顺序：先文本后封面图 —— 文本检测不花钱（规则层短路），
    // 封面图检测要读文件 + 调视觉模型，更贵也更容易降级。
    //
    // **整次发布共享一份预算**（与找局链路的做法一致）：
    // 两次语义判定各调一次模型，不设上限的话最坏要等二十几秒。
    const deadline = Date.now() + PUBLISH_MODERATION_BUDGET_MS;
    const textModeration = await this.moderation.checkText(
      {
        title,
        description: dto.description ?? "",
        tags: dto.tags ?? [],
      },
      { deadline },
    );
    if (!textModeration.passed) {
      throw new UnprocessableEntityException({
        code: "MODERATION_REJECTED",
        message: "活动文案包含不合规信息，请修改后再发布",
        details: {
          hits: textModeration.hits,
          categories: textModeration.categories,
        },
      });
    }

    // ---- 团长自填的自由文本字段：逐个过**规则层**（理由见 HOST_FREE_TEXT_FIELDS）
    for (const { key, label } of HOST_FREE_TEXT_FIELDS) {
      const rules = matchSensitiveWords(dto[key] ?? "");
      if (rules.hits.length > 0) {
        throw new UnprocessableEntityException({
          code: "MODERATION_REJECTED",
          message: `${label}包含不合规信息，请修改后再发布`,
          details: {
            field: key,
            hits: rules.hits,
            categories: rules.categories,
          },
        });
      }
    }

    if (coverKey) {
      const coverModeration = await this.moderation.checkCoverImage(
        coverKey,
        dto.title,
        { deadline },
      );
      if (!coverModeration.passed) {
        throw new UnprocessableEntityException({
          code: "MODERATION_REJECTED",
          message: "活动封面图包含不合规信息，请更换后再发布",
          details: {
            hits: coverModeration.hits,
            categories: coverModeration.categories,
          },
        });
      }
    }

    const row = await this.repository.create(
      hostId,
      { ...dto, title },
      {
        key: coverKey,
        url: coverUrl,
      },
      hostContactPhone,
      {
        // 官方标记与初始状态 —— C 端调用点不传 options，这里就是 false / OPEN（行为不变）
        isOfficial: options.isOfficial ?? false,
        status: options.status === "draft" ? "DRAFT" : "OPEN",
      },
    );
    // 发布成功即返回，向量化在后台跑（不阻塞响应、失败不影响发布）。
    this.scheduleEmbedding(row.id);
    return toActivity(row, { publicBaseUrl: this.storage.publicBaseUrl });
  }

  /**
   * AI 帮写文案。
   *
   * **帮写失败时保留用户输入**（规格要求）—— 既不编造，也不报错：
   * 用户已经写好的标题与描述原样返回，前端提示「生成失败」即可。
   *
   * **生成的文案要再过一遍规则层**：帮写出一段带微信号的文案
   * 比出不来文案更糟 —— 用户不会读规则层的结论，他只读文案本身。
   */
  async copywriting(
    dto: CopywritingRequestDto,
  ): Promise<CopywritingResponseDto> {
    const fallback: CopywritingResponseDto = {
      title: dto.title,
      description: dto.description ?? "",
      tags: [],
      engine: "fallback",
      degraded: true,
    };

    let payload: unknown;
    try {
      payload = await this.ai.post(
        "/discovery/copywriting",
        {
          title: dto.title,
          description: dto.description ?? "",
          category: dto.category ?? "other",
          city: dto.city ?? "",
          scheduled_at: dto.scheduledAt ?? "",
          capacity: dto.capacity ?? 10,
          fee_cents: dto.feeCents ?? null,
        },
        { timeoutMs: COPYWRITING_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      this.logger.warn(
        `activity.copywriting-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return fallback;
    }

    const parsed = parseCopywritingPayload(payload);
    if (!parsed) {
      this.logger.warn("activity.copywriting-contract-mismatch");
      return fallback;
    }

    const rules = matchSensitiveWords(`${parsed.title}\n${parsed.description}`);
    if (rules.hits.length > 0) {
      this.logger.warn(
        `activity.copywriting-rejected hits=${rules.hits.join(",")}`,
      );
      return fallback;
    }

    return {
      title: parsed.title,
      description: parsed.description,
      tags: parsed.tags,
      // ⚠️ **如实反映上游的引擎与降级状态**。
      // 之前这里写死 engine:"ai" / degraded:false ⇒ AI 不可用时
      // （模型返 402、AI 服务降级回显用户输入），
      // **用户自己的输入被标成「AI 生成」** ——
      // 前端就会把回显当生成结果展示，甚至「采用」了它。
      engine: parsed.engine,
      degraded: parsed.degraded,
    };
  }

  /**
   * 后台触发向量化（fire-and-forget）。
   *
   * 为什么用 `void ... .catch()` 而不是队列：
   *   - 活动发布是主流程，embedding 是增强；这里只需要「尽力而为」
   *   - 已知取舍：进程重启会丢掉正在跑的这一条任务
   *   - 兜底：MVP 阶段用 `scripts/backfill-embeddings.mjs` 回填
   *     `embedding IS NULL` 的活动（同时也是失败重跑的入口）
   */
  private scheduleEmbedding(activityId: string): void {
    if (!this.embedding) {
      this.logger.warn(`embedding.service-missing activityId=${activityId}`);
      return;
    }
    void this.embedding.syncActivity(activityId).catch((error: unknown) => {
      this.logger.error(
        `embedding.schedule-failed activityId=${activityId} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });
  }

  async cancel(
    id: string,
    hostId: string,
    dto: CancelActivityDto,
  ): Promise<Activity> {
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (row.hostId !== hostId) {
      // 不是「角色不匹配」，是「不是这个活动的发起人」—— 资源归属问题，用专属错误码。
      throw new ForbiddenException({
        code: "ACTIVITY_NOT_HOST",
        message: "只有发起人可以取消该活动",
      });
    }
    if (row.status === "CANCELLED") {
      throw new ConflictException({
        code: "ACTIVITY_CANCELLED",
        message: "活动已取消",
      });
    }
    if (row.status === "OFFLINE") {
      throw new ConflictException({
        code: "ACTIVITY_OFFLINE",
        message: "活动已下架",
      });
    }
    // 活动开始后不可取消。
    // 边界与状态判定**完全一致**（`now >= scheduledAt` 就算「已开始」），
    // 否则会出现「显示进行中却还能取消」这种自相矛盾的状态。
    // 理由：MVP 没有站内消息也没有微信服务通知，开始后取消 = 让报名者白跑一趟。
    if (Date.now() >= row.scheduledAt.getTime()) {
      throw new UnprocessableEntityException({
        code: "ACTIVITY_ALREADY_STARTED",
        message: "活动已开始，无法取消",
      });
    }

    const cancelled = await this.repository.cancel(id, dto.reason);
    return toActivity(cancelled, { publicBaseUrl: this.storage.publicBaseUrl });
  }
}

/**
 * 解析 AI 服务返回的帮写结果。
 *
 * **形状对不上就返回 `null`** —— 由调用方走降级（保留用户输入）。
 * 不做「宽松解析」：把一份不认识的结构当成生成结果，
 * 等于把契约漂移变成「用户表单里出现了莫名其妙的内容」。
 */
function parseCopywritingPayload(payload: unknown): {
  title: string;
  description: string;
  tags: string[];
  engine: "ai" | "fallback";
  degraded: boolean;
} | null {
  if (typeof payload !== "object" || payload === null) return null;
  const raw = payload as Record<string, unknown>;
  if (typeof raw.title !== "string" || typeof raw.description !== "string") {
    return null;
  }
  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .filter((tag): tag is string => typeof tag === "string")
        .slice(0, 10)
    : [];
  // ⚠️ **engine / degraded 必须读出来** —— 上游降级时会把用户输入回显回来，
  // 那个响应的 engine 是 "fallback"。这里丢掉它，调用方就会把回显当生成结果。
  const engine = raw.engine === "fallback" ? "fallback" : "ai";
  const degraded = raw.degraded === true || engine === "fallback";
  return {
    title: raw.title,
    description: raw.description,
    tags,
    engine,
    degraded,
  };
}
