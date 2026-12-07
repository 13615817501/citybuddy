import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsEnum, IsInt, IsOptional, IsUUID, Min } from "class-validator";
import { CreateActivityDto } from "../../activity/dto/activity.dto";

/**
 * 官方发布时可选的**初始状态** —— 只有「草稿」与「直接上线」两种。
 *
 * ⚠️ **不复用 `ActivityStatusDto`**：那个枚举有 7 个值，运营不该能把活动
 * 直接发成 `cancelled` / `offline` / `completed`。窄口径单独钉死。
 */
export enum OfficialPublishStatusDto {
  DRAFT = "draft",
  OPEN = "open",
}

/**
 * B 端发布官方活动的请求体（0007c）。
 *
 * = C 端发局的全部字段 **+ `hostId` + `status`**。
 *
 * ⚠️ **用 `extends` 而不是重抄一份字段** —— 抄一份就是第二个事实源：
 * 以后 C 端发局加了字段，B 端会**静默少一个**，而且没有任何检查会发现。
 * 继承之后 `dto-drift.spec.ts` 也能沿原型链把继承来的 `@ApiProperty` 一起断言到。
 *
 * ⚠️ **刻意没有 `isOfficial` 字段** —— 这个端点只发官方局，标记由服务端强制写入。
 * 全局管道是 `whitelist + forbidNonWhitelisted`，所以调用方**传了会被 422 拒掉**
 * （`packages/shared` 的 Zod 是剥掉未知键，两边都达到「不接受调用方指定」的效果，
 * 只是拒绝的方式不同）。
 *
 * ⚠️ **`hostId` 是运营在表单里选的官方身份，不是调用者本人** ——
 * 写成「运营自己当 host」的话，C 端展示的就是运营账号的昵称与信用分。
 */
export class AdminCreateActivityDto extends CreateActivityDto {
  @ApiProperty({
    description:
      "发布身份 —— 必须是平台登记的官方身份（`GET /admin/official-hosts` 里的那些），否则 422 HOST_NOT_OFFICIAL",
    format: "uuid",
  })
  @IsUUID()
  hostId!: string;

  @ApiPropertyOptional({
    description: "存草稿还是直接上线；缺省为直接上线",
    enum: OfficialPublishStatusDto,
    default: OfficialPublishStatusDto.OPEN,
  })
  @IsOptional()
  @IsEnum(OfficialPublishStatusDto)
  status?: OfficialPublishStatusDto;
}

/**
 * 官方发布身份 —— B 端发布页那个身份选择器的数据源。
 *
 * ⚠️ **只有这四项**：设计稿身份卡上那句副文案（「综合类 / 破冰组队」
 * 「羽球/飞盘/滨江跑」）契约里没有，**不返回也不显示**。
 */
export class OfficialHostDto {
  @ApiProperty({ description: "官方身份的账号标识", format: "uuid" })
  id!: string;

  @ApiProperty({
    description: "官方身份的昵称 —— C 端活动卡与详情页展示的就是它",
    example: "CityBuddy 官方搭子俱乐部",
  })
  nickname!: string;

  @ApiPropertyOptional({
    description: "官方身份的头像；没上传过就是 null（前端退回首字徽章）",
    nullable: true,
  })
  avatarUrl!: string | null;

  @ApiProperty({
    description:
      "信用分（0–100）—— 冷启动排序里「官方优先」之后按它降序，所以官方身份之间的分值差异会影响排序",
    minimum: 0,
    maximum: 100,
    example: 96,
  })
  creditScore!: number;

  @ApiProperty({
    description:
      "该身份**曾上线**的官方局数量（草稿不计）—— B04 身份卡副标题用它区分各个身份；0 表示还没发过",
    minimum: 0,
    example: 12,
  })
  @IsInt()
  @Min(0)
  publishedOfficialCount!: number;
}

/**
 * 官方种子池统计 —— **只有这两项**。
 *
 * ⚠️ 设计稿 B04 右栏另外三项（平均满员耗时 4.2h / 带动真实新用户 68 人 /
 * 成局转化健康度 88%）**库里算不出来**：没有满员时刻（`enrolled_count` 只有当前值、
 * 没有变更历史）、没有注册来源归因链路、没有目标值配置。
 * 契约里不存在这些字段，前端就没有「必须编一个数字填上去」的压力。
 */
export class OfficialActivityStatsDto {
  @ApiProperty({
    description: "进行中的官方局：带官方标记、可报名、且尚未结束",
    minimum: 0,
    example: 12,
  })
  @IsInt()
  @Min(0)
  ongoingOfficial!: number;

  @ApiProperty({
    description: "今日新增官方局（日界固定东八区，与运营看板同一口径）",
    minimum: 0,
    example: 3,
  })
  @IsInt()
  @Min(0)
  todayNewOfficial!: number;

  @ApiProperty({
    description:
      "草稿态官方局：存了还没上线（B04 大盘第三格；稿上那格是算不出来的「带动新用户」，不画）",
    minimum: 0,
    example: 2,
  })
  @IsInt()
  @Min(0)
  draftOfficial!: number;

  @ApiProperty({
    description:
      "已满员且仍在进行中的官方局（B04 环形图用它除以 ongoingOfficial 画真实满员率）",
    minimum: 0,
    example: 4,
  })
  @IsInt()
  @Min(0)
  fullOfficial!: number;
}
