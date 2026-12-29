import {
  CreateBucketCommand,
  GetBucketPolicyCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  S3Client,
} from "@aws-sdk/client-s3";

/**
 * 对象存储（S3 兼容）的**共用底层逻辑**。
 *
 * ⚠️ **为什么抽出来**：`StorageService.ensureBucket()` 原来是自己私有的，
 * 而**桶只在签发上传地址时才会被懒创建** ⇒ 全新环境里如果没人发局，
 * **桶根本不存在**。种子封面装配脚本也要建桶 —— 如果把这段逻辑抄一份进脚本，
 * 就是两份事实源（以后改策略只改了一处 ⇒ 另一个环境炸）。
 *
 * ⇒ 这里放**纯函数**，`StorageService` 与 `prisma/seed-cover-assets.ts` 都调它。
 */

/** 构造 S3 客户端所需的参数（两个客户端只差 endpoint，其余必须一致）。 */
export interface S3ClientOptions {
  /** 服务端可达的端点 —— 容器化部署时是 compose 的 service name */
  endpoint: string | undefined;
  region: string | undefined;
  /** path-style 寻址（MinIO 必须开） */
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
}

/** 构造一个 S3 客户端。 */
export function buildS3Client(options: S3ClientOptions): S3Client {
  return new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    forcePathStyle: options.forcePathStyle,
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    },
  });
}

/** 打日志的最小接口 —— Nest 的 `Logger` 与脚本里的 `console` 都满足。 */
export interface BucketLogger {
  log(message: string): void;
  warn(message: string): void;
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
export async function ensureBucketWithPublicRead(
  s3: S3Client,
  bucket: string,
  logger: BucketLogger,
): Promise<void> {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
      logger.log(`storage.bucket-created bucket=${bucket}`);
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
  await ensurePublicReadPolicy(s3, bucket, logger);
}

/** 桶上没有策略时补一份「只放开 GetObject」的公开读策略。 */
async function ensurePublicReadPolicy(
  s3: S3Client,
  bucket: string,
  logger: BucketLogger,
): Promise<void> {
  try {
    await s3.send(new GetBucketPolicyCommand({ Bucket: bucket }));
    // 已经有策略 —— 不碰（生产可能是 CDN OAC 或更严的策略）
    return;
  } catch (error: unknown) {
    const code = (error as { name?: string }).name;
    if (code !== "NoSuchBucketPolicy") {
      // 取策略失败但原因不是「没有策略」—— 例如没权限读策略。
      // 这时不该挡住上传（写权限可能还在），只记一条日志。
      logger.warn(
        `storage.bucket-policy-check-skipped bucket=${bucket} error=${code}`,
      );
      return;
    }
  }
  await s3.send(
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
  logger.log(`storage.bucket-policy-set bucket=${bucket}`);
}
