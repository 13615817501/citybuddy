import {
  CreateBucketCommand,
  GetBucketPolicyCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  COVER_KEY_PREFIX,
  coverUrlOf,
  extensionOf,
} from "../../common/constants/cover-keys";

/** 签发一个封面图上传地址的结果。 */
export interface CoverUploadUrl {
  /** 预签名 PUT 地址 —— 客户端把文件直传到这里，文件不经过业务后端 */
  uploadUrl: string;
  /** 对象存储中的对象标识 —— 发局时回传它 */
  coverKey: string;
  /** 该对象的可访问地址 */
  coverUrl: string;
  /** 有效期（秒） */
  expiresIn: number;
}

/**
 * 对象存储（S3 兼容）访问封装 —— 封面图直传用。
 *
 * **职责边界**：这里只做「签地址」与「算地址」，**不碰业务数据**。
 * 业务规则（发局校验、状态流转）在 activity 模块。
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  /**
   * S3 客户端**惰性创建**。
   *
   * 为什么不在构造时 new：
   *   - API 的启动路径不该依赖对象存储的可达性 —— 对象存储挂了不该让整个 API 起不来；
   *   - 只有真正要签发上传地址时才需要它。
   */
  private client?: S3Client;

  /** 桶是否已经确认存在（避免每次签地址都 HEAD 一次）。 */
  private bucketEnsured = false;

  constructor(private readonly config: ConfigService) {}

  /** 公开访问地址前缀（含桶名）—— 封面图地址由它 + 对象 key 派生。 */
  get publicBaseUrl(): string {
    return this.config.get<string>("app.s3PublicBaseUrl", "");
  }

  /** 由对象 key 算出可访问地址。 */
  publicUrlOf(coverKey: string): string {
    return coverUrlOf(this.publicBaseUrl, coverKey);
  }

  /**
   * 签发一个封面图上传地址。
   *
   * **内容类型签进了签名里** —— SigV4 会把 `Content-Type` 头纳入签名，
   * 客户端必须原样带上才能上传成功。这就把「类型限制」落在了对象存储那一层，
   * 而不只是我们自己的校验。
   *
   * **体积限制签不进去** —— S3 的 PUT 预签名只签方法与主机，
   * 所以体积是在**签发前**按客户端上报的 `size` 拦掉的。
   */
  async createCoverUploadUrl(input: {
    fileName: string;
    contentType: string;
  }): Promise<CoverUploadUrl> {
    const expiresIn = this.config.get<number>("app.s3UploadUrlTtlSeconds", 900);
    const coverKey = this.buildCoverKey(input.contentType);

    try {
      await this.ensureBucket();
      const command = new PutObjectCommand({
        Bucket: this.bucket(),
        Key: coverKey,
        ContentType: input.contentType,
      });
      const uploadUrl = await getSignedUrl(this.s3(), command, { expiresIn });
      return {
        uploadUrl,
        coverKey,
        coverUrl: this.publicUrlOf(coverKey),
        expiresIn,
      };
    } catch (error: unknown) {
      // 对象存储不可用是**外部依赖**的问题，不是调用方的错误 —— 统一 503。
      this.logger.error(
        `storage.cover-upload-url-failed error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new ServiceUnavailableException({
        code: "STORAGE_SERVICE_UNAVAILABLE",
        message: "对象存储暂时不可用，请稍后再试",
      });
    }
  }

  /**
   * 把对象读回来（封面图合规判定用）。
   *
   * **这不违反「文件不经后端中转」** —— 那条约束说的是**上传**路径
   * （客户端直传对象存储，文件流不经过业务后端）。
   * 这里是**发局时把已经在对象存储里的图读回来做合规判定**，
   * 是「读」不是「中转上传」。
   *
   * 读不到就抛错 —— 调用方（合规判定）据此走降级放行。
   */
  async getObjectBytes(coverKey: string): Promise<Buffer> {
    const res = await this.s3().send(
      new GetObjectCommand({
        Bucket: this.bucket(),
        Key: coverKey,
      }),
    );
    const body = res.Body;
    if (!body) {
      throw new Error(`对象存储返回空内容: ${coverKey}`);
    }
    const bytes = await body.transformToByteArray();
    return Buffer.from(bytes);
  }

  /**
   * 上传一段 Buffer 并返回公开访问地址 —— 导出报名表用。
   *
   * key 格式：`exports/{yyyy}/{mm}/{uuid}.csv`
   * 桶已有公开读策略，上传后直接可通过 publicUrl 访问。
   */
  async uploadBuffer(
    buffer: Buffer,
    key: string,
    contentType: string,
  ): Promise<{ publicUrl: string }> {
    await this.ensureBucket();
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.bucket(),
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
    );
    return { publicUrl: this.publicUrlOf(key) };
  }

  /**
   * 生成 exports/ 前缀的对象 key。
   * 格式：`exports/{yyyy}/{mm}/{uuid}.csv`
   */
  buildExportKey(): string {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    return `exports/${year}/${month}/${randomUUID()}.csv`;
  }

  /**
   * 生成对象 key —— **服务端生成，客户端不能自定义**。
   *
   * 格式：`activities/{yyyy}/{mm}/{uuid}.{ext}`
   * （约定见 `common/constants/cover-keys.ts`）
   */
  private buildCoverKey(contentType: string): string {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    const ext = extensionOf(contentType);
    return `${COVER_KEY_PREFIX}${year}/${month}/${randomUUID()}.${ext}`;
  }

  /**
   * 确认桶存在、并且**有公开读策略**。
   *
   * 为什么要有这一步：本地 MinIO 的桶不会自动创建、默认也是私有的，
   * 而「先手动建桶 + 手动配策略」是新人第一次跑起来最容易卡住的地方。
   *
   * **已有策略就不动** —— 生产环境的桶可能配了 CDN OAC 或更严的策略，
   * 由代码去覆盖它是越权。只有「桶没有策略」时我们才补一份。
   *
   * 策略只放开 `GetObject`：**读公开、写仍要凭据**（上传走预签名 URL）。
   */
  private async ensureBucket(): Promise<void> {
    if (this.bucketEnsured) return;
    const bucket = this.bucket();
    try {
      await this.s3().send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      try {
        await this.s3().send(new CreateBucketCommand({ Bucket: bucket }));
        this.logger.log(`storage.bucket-created bucket=${bucket}`);
      } catch (error: unknown) {
        // 桶已经属于我们时会报 BucketAlreadyOwnedByYou —— 那正是我们想要的状态
        const code = (error as { name?: string }).name;
        if (
          code !== "BucketAlreadyOwnedByYou" &&
          code !== "BucketAlreadyExists"
        ) {
          throw error;
        }
      }
    }
    await this.ensurePublicReadPolicy(bucket);
    this.bucketEnsured = true;
  }

  /** 桶上没有策略时补一份「只放开 GetObject」的公开读策略。 */
  private async ensurePublicReadPolicy(bucket: string): Promise<void> {
    try {
      await this.s3().send(new GetBucketPolicyCommand({ Bucket: bucket }));
      // 已经有策略 —— 不碰（生产可能是 CDN OAC 或更严的策略）
      return;
    } catch (error: unknown) {
      const code = (error as { name?: string }).name;
      if (code !== "NoSuchBucketPolicy") {
        // 取策略失败但原因不是「没有策略」—— 例如没权限读策略。
        // 这时不该挡住上传（写权限可能还在），只记一条日志。
        this.logger.warn(
          `storage.bucket-policy-check-skipped bucket=${bucket} error=${code}`,
        );
        return;
      }
    }
    await this.s3().send(
      new PutBucketPolicyCommand({
        Bucket: bucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { AWS: ["*"] },
              Action: ["s3:GetObject"],
              Resource: [`arn:aws:s3:::${bucket}/*`],
            },
          ],
        }),
      }),
    );
    this.logger.log(`storage.bucket-policy-set bucket=${bucket}`);
  }

  private s3(): S3Client {
    if (!this.client) {
      this.client = new S3Client({
        endpoint: this.config.get<string>("app.s3Endpoint"),
        region: this.config.get<string>("app.s3Region"),
        forcePathStyle: this.config.get<boolean>("app.s3ForcePathStyle", true),
        credentials: {
          accessKeyId: this.config.get<string>("app.s3AccessKey", ""),
          secretAccessKey: this.config.get<string>("app.s3SecretKey", ""),
        },
      });
    }
    return this.client;
  }

  private bucket(): string {
    return this.config.get<string>("app.s3Bucket", "");
  }
}
