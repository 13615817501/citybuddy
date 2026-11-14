import { ApiProperty } from "@nestjs/swagger";

export class ErrorBodyDto {
  @ApiProperty({
    description: "错误码 —— 前端按 code 分支，不按 HTTP 状态猜",
    example: "ACTIVITY_FULL",
  })
  code!: string;

  @ApiProperty({ description: "错误文案", example: "活动名额已满" })
  message!: string;

  @ApiProperty({
    description: "补充信息（参数校验失败时是字段级约束）",
    required: false,
    type: Object,
  })
  details?: unknown;
}

/**
 * 错误响应体 —— `packages/shared` 的 `ErrorResponseSchema` 对应物。
 *
 * **类名必须叫 `ErrorDto`** —— api-client 的生成器拿 schema 名当类型名。
 */
export class ErrorDto {
  @ApiProperty({ description: "错误详情", type: ErrorBodyDto })
  error!: ErrorBodyDto;
}
