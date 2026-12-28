import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

/**
 * 报名记录与账号级紧急联系人的存储。
 *
 * ⚠️ **本层只搬运密文** —— `emergencyContactName` / `emergencyContactPhone`
 * 传进来时**已经是密文**。加解密在 `EmergencyContactService` 里做（design.md D6），
 * 这样「哪里加密」在代码里只有一处答案，也不会出现「某个调用点忘了加密」。
 */
@Injectable()
export class EnrollmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByActivityAndUser(
    activityId: string,
    userId: string,
  ): Promise<EnrollmentRow | null> {
    return this.prisma.enrollment.findUnique({
      where: { activityId_userId: { activityId, userId } },
      include: { user: { select: { nickname: true } } },
    });
  }

  /**
   * 报名 + 占用名额 + 活动转 full + 写入账号级紧急联系人 —— **必须在同一事务内**。
   *
   * **为什么账号级紧急联系人也在这里写**：主规格 E2 说的是
   * 「报名时以本次填写为准更新已保存的紧急联系人」，而且它必须与报名记录
   * **原子地**生效 —— 报名被拒时，账号上已保存的紧急联系人**不能**被改动
   * （design.md D2 / 规格的「报名被拒时不改动已保存的紧急联系人」）。
   * 两处写入分开做就会出现「报名失败但联系人被改了」这种脏状态。
   *
   * ⚠️ **占名额是「一条带护栏的语句」，不是「先查后写」**（design.md D1）：
   *
   * ```sql
   * UPDATE activity
   *    SET enrolled_count = enrolled_count + 1
   *  WHERE id = :id
   *    AND status NOT IN ('CANCELLED','OFFLINE')   -- 活动不可报名
   *    AND scheduled_at > :now                      -- 报名未截止
   *    AND enrolled_count < :capacity               -- 名额未满
   * ```
   *
   * 「先查后写」是典型的 lost update：两个并发请求读到同一个 `enrolledCount`、
   * 写出同一个数 —— 报名记录建了两条，人数却只加了一次。
   * Postgres 在 `READ COMMITTED` 下，`UPDATE` 撞上并发更新的行会
   * **等对方提交，然后按新版本重新判定 `WHERE`** ——
   * 所以「护栏 + 自增同一条语句」天然是 compare-and-swap：
   * 抢不到的那个更新 0 行。
   *
   * 判定与写入放在**同一条语句**里还顺手堵掉了一个窗口：
   * 若把「资格判定」与「占名额」分成两段，发起人在这两段之间取消活动，
   * 报名仍会成功 —— 而「已取消的活动不可报名」是 activity-publishing 的 P5 承诺。
   */
  async enrollWithQuota(
    activityId: string,
    userId: string,
    data: {
      /** 密文 */
      emergencyContactName: string;
      /** 密文 */
      emergencyContactPhone: string;
      agreementAcceptedAt: Date;
    },
  ): Promise<{ enrollment: EnrollmentRow; enrolledCount: number }> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // ⚠️ 用 `Date.now()` 而不是 `new Date()`：
        // 「恰好等于开始时刻」这个边界要能测 —— `Date.now()` 可以被 jest 冻结，
        // `new Date()` 冻不住。边界口径与取消侧（`ActivityService.cancel`）完全一致。
        const nowMs = Date.now();
        const now = new Date(nowMs);
        const activity = await tx.activity.findUnique({
          where: { id: activityId },
          select: { capacity: true, enrolledCount: true, status: true },
        });
        if (!activity) {
          throw new Error("ACTIVITY_NOT_FOUND");
        }

        // 资格判定 + 占名额 —— 同一条语句（护栏见上面的说明）
        const claimed = await tx.activity.updateMany({
          where: {
            id: activityId,
            // 活动不可报名：已取消 / 已强制下架
            status: { notIn: ["CANCELLED", "OFFLINE"] },
            // 报名截止：以**活动的开始时刻**判定（不是派生状态 —— 状态不落库）
            scheduledAt: { gt: now },
            // 名额未满
            enrolledCount: { lt: activity.capacity },
          },
          data: { enrolledCount: { increment: 1 } },
        });

        if (claimed.count === 0) {
          // 护栏没命中 —— 重新读一次来区分「为什么不行」（design.md D3）。
          // 这一步**只用于给原因**，不参与放行判定。
          throw new Error(
            await this.reasonOf(tx, activityId, activity.capacity, nowMs),
          );
        }

        const enrollment = await tx.enrollment.create({
          data: { activityId, userId, ...data },
          include: { user: { select: { nickname: true } } },
        });

        // 账号级紧急联系人：以本次填写为准（一行覆盖）。
        // 存的是**同一份密文** —— 两个域解出来是同一个值，不必再加密一次。
        await tx.userEmergencyContact.upsert({
          where: { userId },
          update: {
            name: data.emergencyContactName,
            phone: data.emergencyContactPhone,
          },
          create: {
            userId,
            name: data.emergencyContactName,
            phone: data.emergencyContactPhone,
          },
        });

        // 名额占满 → 活动转 full。
        // ⚠️ **同样要带 status 护栏**：否则发起人在这两次更新之间取消活动，
        // 这一句会把 CANCELLED 覆盖回 FULL —— 取消被悄悄撤销了。
        await tx.activity.updateMany({
          where: {
            id: activityId,
            status: { notIn: ["CANCELLED", "OFFLINE"] },
            enrolledCount: { gte: activity.capacity },
          },
          data: { status: "FULL" },
        });

        const current = await tx.activity.findUnique({
          where: { id: activityId },
          select: { enrolledCount: true },
        });

        return { enrollment, enrolledCount: current?.enrolledCount ?? 0 };
      });
    } catch (error) {
      // 同一用户并发重复报名时，服务层的预检会被穿过 ——
      // 兜住的是数据库的唯一约束（同一活动 + 同一用户）。
      // **映射必须放在 $transaction 之外**：事务里一条语句失败后事务已 aborted，
      // 在事务内 catch 住再往下查只会拿到一个更让人困惑的错误。
      if (isUniqueConstraintViolation(error)) {
        throw new Error("ENROLLMENT_DUPLICATED");
      }
      throw error;
    }
  }

  /**
   * 报名没抢到名额时，判定「为什么」—— 重新读一次活动（design.md D3）。
   *
   * 护栏把四种拒绝合并成「更新 0 行」这一个信号；不重新读的话，
   * 一个**已经被取消**的活动会回一句「名额已满」—— 用户看到的是假原因。
   */
  private async reasonOf(
    tx: Prisma.TransactionClient,
    activityId: string,
    capacity: number,
    nowMs: number,
  ): Promise<string> {
    const current = await tx.activity.findUnique({
      where: { id: activityId },
      select: { status: true, scheduledAt: true, enrolledCount: true },
    });
    if (!current) {
      return "ACTIVITY_NOT_FOUND";
    }
    // 取消 / 下架**优先于**时间判定（与活动状态判定的口径一致）
    if (current.status === "CANCELLED") {
      return "ACTIVITY_CANCELLED";
    }
    if (current.status === "OFFLINE") {
      return "ACTIVITY_OFFLINE";
    }
    if (current.scheduledAt.getTime() <= nowMs) {
      return "ENROLLMENT_CLOSED";
    }
    if (current.enrolledCount >= capacity) {
      return "ACTIVITY_FULL";
    }
    // 理论上到不了这里（护栏不成立说明上面某个条件成立）；
    // 兜底按「名额已满」处理 —— 宁可报保守的错，也不放行。
    return "ACTIVITY_FULL";
  }

  /**
   * 取消报名 + 释放名额 —— **必须在同一事务内**（0020）。
   *
   * ⚠️ **与报名侧对称的护栏思路，但方向相反**（design.md D3）：
   *
   * ```sql
   * UPDATE activity
   *    SET enrolled_count = enrolled_count - 1
   *  WHERE id = :id
   *    AND status NOT IN ('CANCELLED','OFFLINE')  -- 只对「正常」活动释放
   *    AND scheduled_at > :now                    -- 开始前才允许取消
   *    AND enrolled_count > 0                     -- 防超减：不会减成负数
   * ```
   *
   * `enrolled_count > 0` 这条护栏是报名侧 `enrolled_count < capacity`（防超占）
   * 的**镜像**（防超减）。
   *
   * ## ⚠️ **为什么顺序是「先抢取消权、再释放名额」**
   *
   * 反过来（先减名额、再把报名置 `cancelled`）会**双释放**：
   * 两个并发的取消请求都读到「报名还没取消」，都减一次名额 ——
   * `enrolled_count > 0` 挡不住这个（人数 5 → 3，而只取消了一人）。
   *
   * 所以**先**用一条带护栏的 `UPDATE enrollment ... WHERE status <> 'CANCELLED'`
   * **CAS 抢占取消权**：只有把报名改成 `CANCELLED` 成功的那一个请求
   * 才有资格去动名额。抢不到的那一个拿到 `ENROLLMENT_CANCELLED`（幂等）。
   *
   * 事务内任何一步失败都会**整体回滚**（包括那一步「置为已取消」），
   * 所以不会出现「报名已取消但名额没释放」的半截状态。
   */
  async cancelWithQuotaRelease(
    activityId: string,
    userId: string,
  ): Promise<EnrollmentRow> {
    return this.prisma.$transaction(async (tx) => {
      // ⚠️ 用 `Date.now()` —— 边界测试要能冻住「恰好等于开始时刻」（与报名侧同口径）
      const nowMs = Date.now();
      const now = new Date(nowMs);

      // ---- 前置读：**只用于区分原因**，不作为放行依据（design.md D4）----
      const activity = await tx.activity.findUnique({
        where: { id: activityId },
        select: {
          capacity: true,
          enrolledCount: true,
          status: true,
          scheduledAt: true,
        },
      });
      if (!activity) {
        throw new Error("ACTIVITY_NOT_FOUND");
      }
      // 取消 / 下架**优先于**时间判定（与报名侧 reasonOf 的口径一致）
      if (activity.status === "CANCELLED") {
        throw new Error("ACTIVITY_CANCELLED");
      }
      if (activity.status === "OFFLINE") {
        throw new Error("ACTIVITY_OFFLINE");
      }
      // 开始时刻已过（含恰好等于）⇒ 不可取消
      if (activity.scheduledAt.getTime() <= nowMs) {
        throw new Error("ENROLLMENT_CANCEL_CLOSED");
      }

      const enrollment = await tx.enrollment.findUnique({
        where: { activityId_userId: { activityId, userId } },
        include: { user: { select: { nickname: true } } },
      });
      if (!enrollment) {
        throw new Error("ENROLLMENT_NOT_FOUND");
      }
      // 已取消 ⇒ 幂等拒绝（**不重复释放名额**）
      if (enrollment.status === "CANCELLED") {
        throw new Error("ENROLLMENT_CANCELLED");
      }

      // ---- ① 抢占取消权（CAS）—— 只有赢家才去动名额 ----
      const claimed = await tx.enrollment.updateMany({
        where: {
          activityId,
          userId,
          // 护栏：已经取消的不再处理 ⇒ 并发重复取消只会有一个赢家
          status: { not: "CANCELLED" },
        },
        data: { status: "CANCELLED" },
      });
      if (claimed.count === 0) {
        // 并发的另一个请求已经取消掉了 ⇒ 幂等
        throw new Error("ENROLLMENT_CANCELLED");
      }

      // ---- ② 释放名额 —— 一条带护栏的语句（与报名侧对称）----
      const released = await tx.activity.updateMany({
        where: {
          id: activityId,
          // 只对「正常」活动释放：已取消 / 已下架不碰
          status: { notIn: ["CANCELLED", "OFFLINE"] },
          // 开始前才允许取消
          scheduledAt: { gt: now },
          // 防超减
          enrolledCount: { gt: 0 },
        },
        data: { enrolledCount: { decrement: 1 } },
      });
      if (released.count === 0) {
        const reason = await this.cancelReasonOf(tx, activityId, nowMs);
        if (reason !== "ENROLLMENT_QUOTA_ALREADY_RELEASED") {
          throw new Error(reason);
        }
        // 名额计数已经是 0（历史数据漂移 / 别处已释放过）⇒
        // **不减也不报错**：用户的取消照样生效（报名置已取消），
        // 只是这一次不再动计数（减了会变成负数）。
      }

      // ---- ③ 满员回退 FULL → OPEN ----
      // ⚠️ **要带 status 护栏**：否则「并发里活动被取消」会被这句悄悄覆盖回 OPEN。
      // ⚠️ 也要带 `enrolled_count < capacity`：只有真的还有空位才回到可报名。
      await tx.activity.updateMany({
        where: {
          id: activityId,
          status: "FULL",
          enrolledCount: { lt: activity.capacity },
        },
        data: { status: "OPEN" },
      });

      const updated = await tx.enrollment.findUnique({
        where: { id: enrollment.id },
        include: { user: { select: { nickname: true } } },
      });
      if (!updated) {
        // 报名行刚被本事务改过，不可能消失 —— 真消失了就是数据被外部删了
        throw new Error("ENROLLMENT_NOT_FOUND");
      }
      return updated;
    });
  }

  /**
   * 释放名额没命中时的原因 —— 与报名侧的 `reasonOf` 同款（重新读一次）。
   *
   * 「重新读」只用于**给原因**，判定本身由护栏语句负责。
   */
  private async cancelReasonOf(
    tx: Prisma.TransactionClient,
    activityId: string,
    nowMs: number,
  ): Promise<string> {
    const current = await tx.activity.findUnique({
      where: { id: activityId },
      select: { status: true, scheduledAt: true, enrolledCount: true },
    });
    if (!current) {
      return "ACTIVITY_NOT_FOUND";
    }
    if (current.status === "CANCELLED") {
      return "ACTIVITY_CANCELLED";
    }
    if (current.status === "OFFLINE") {
      return "ACTIVITY_OFFLINE";
    }
    if (current.scheduledAt.getTime() <= nowMs) {
      return "ENROLLMENT_CANCEL_CLOSED";
    }
    if (current.enrolledCount <= 0) {
      // 计数已经是 0 —— 名额**早就不在这个报名身上**了（不是并发问题）
      return "ENROLLMENT_QUOTA_ALREADY_RELEASED";
    }
    // 理论上到不了这里（护栏的四个条件都被上面覆盖了）；
    // 兜底给一个**说得清**的码 —— 宁可让用户重试，也不谎报「活动已取消」
    return "ENROLLMENT_CANCEL_CONFLICT";
  }

  async findById(id: string): Promise<EnrollmentRow | null> {
    return this.prisma.enrollment.findUnique({
      where: { id },
      include: { user: { select: { nickname: true } } },
    });
  }

  /**
   * 「我参与的活动」读模型 —— **一次查询 join 出活动标题与开始时间**。
   *
   * ## 为什么 join（design.md D6）
   *
   * 个人中心要显示「这是哪个局、什么时候」⇒ 需要活动的**当前**标题与开始时间
   * （取当前值，不做报名时的快照 —— 快照会让列表显示过时的名字，点进去对不上）。
   *
   * ⚠️ **禁止 N+1**：逐条取详情 = 1 + N 次查询；个人中心一次可能十几条
   * ⇒ 十几次往返。**一次 join 拿全**（规格里写死了「查询次数不随记录数增长」）。
   *
   * ⚠️ **活动被删时两列都是 `null`** —— Prisma 的 `include` 对**缺失的关联**给出 `null`
   * （不是抛错、不是空字符串）⇒ 「拿不到标题」与「标题是空的」**分得开**。
   */
  async listByUser(userId: string): Promise<MyEnrollmentRow[]> {
    return this.prisma.enrollment.findMany({
      where: { userId },
      include: {
        user: { select: { nickname: true } },
        activity: { select: { title: true, scheduledAt: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * 按活动列报名人（活动详情页的「已报名搭子头像」）。
   *
   * ⚠️ **已取消的报名不在名单里** —— 名单是「当前参加的人」，不是报名历史。
   *
   * ⚠️ **走独立的 `include`**：名单要头像，而 `EnrollmentRow` 只 select 了昵称。
   * 这里**不改** `EnrollmentRow`，`toEnrollment` 一行都不动 ——
   * 0004b 的安全默认值（紧急联系人默认不带）因此原封不动。
   */
  async listByActivity(
    activityId: string,
  ): Promise<EnrollmentParticipantRow[]> {
    return this.prisma.enrollment.findMany({
      where: { activityId, status: { not: "CANCELLED" } },
      include: {
        user: {
          select: {
            nickname: true,
            avatarUrl: true,
            creditScore: true,
            preferenceSubTags: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /** 活动是否存在 —— 名单接口的 404 判定。 */
  async activityExists(activityId: string): Promise<boolean> {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { id: true },
    });
    return activity !== null;
  }

  /**
   * 导出报名表 —— 显式 SELECT 字段，**物理排除紧急联系人**。
   *
   * ⚠️ **安全红线**：这里绝不 SELECT emergency_contact_name / emergency_contact_phone。
   * 即便上层忘了过滤，这里结构上就不含敏感字段。
   */
  async listForExport(activityId: string): Promise<
    Array<{
      status: string;
      createdAt: Date;
      user: { nickname: string };
    }>
  > {
    return this.prisma.enrollment.findMany({
      where: { activityId, status: { not: "CANCELLED" } },
      select: {
        // ⚠️ 显式指定字段 —— 绝不用 SELECT *
        status: true,
        createdAt: true,
        user: { select: { nickname: true } },
        // ⚠️ 刻意不 select emergencyContactName / emergencyContactPhone
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /** 查询活动的 hostId 与 endsAt —— 导出报名表权限校验用。 */
  async findActivityHostAndEnds(
    activityId: string,
  ): Promise<{ hostId: string; endsAt: Date } | null> {
    return this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { hostId: true, endsAt: true },
    });
  }
}

/**
 * 唯一约束冲突（`P2002`）—— 同一活动 + 同一用户重复报名。
 *
 * **为什么自己判而不是 `instanceof Prisma.PrismaClientKnownRequestError`**：
 * 那个类要从 `@prisma/client` 引**值**（不是类型），而本文件只需要认一个码。
 * 这里用鸭子类型判 `code`，避免为了一个错误码多引一个运行时依赖。
 */
function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export type EnrollmentRow = Prisma.EnrollmentGetPayload<{
  include: { user: { select: { nickname: true } } };
}>;

/**
 * 「我参与的活动」读模型的行类型 —— **额外带了活动标题与开始时间**。
 *
 * ⚠️ **`activity` 可能整个是 `null`**（活动被删了）⇒ 两列都给 `null`。
 */
export type MyEnrollmentRow = Prisma.EnrollmentGetPayload<{
  include: {
    user: { select: { nickname: true } };
    activity: { select: { title: true; scheduledAt: true } };
  };
}>;

/**
 * 名单用的行类型 —— 额外带了头像。
 *
 * 它**兼容** `EnrollmentRow`（多一个字段不影响结构化赋值），
 * 所以名单仍然可以走 `toEnrollment(row)` 的默认参数。
 */
export type EnrollmentParticipantRow = Prisma.EnrollmentGetPayload<{
  include: {
    user: {
      select: {
        nickname: true;
        avatarUrl: true;
        creditScore: true;
        preferenceSubTags: true;
      };
    };
  };
}>;
