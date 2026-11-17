import { ApiProperty } from "@nestjs/swagger";

/**
 * 行政区划（城市或区）。
 *
 * ⚠️ **这份字典只有后端这一份**（`common/geo/districts.ts`）——
 * 前端通过 `GET /geo/districts` 取，不复制、不硬编码区名
 * （「临港」归 `310115` 这类约定一旦分叉就查不出来了）。
 */
export class AdministrativeDivisionDto {
  @ApiProperty({
    description: "行政区划代码（GB/T 2260）",
    example: "310115",
  })
  code!: string;

  @ApiProperty({
    description: "展示用短名，与用户口语一致（「浦东」而非「浦东新区」）",
    example: "浦东",
  })
  name!: string;

  @ApiProperty({
    description: "行政区划正式名称",
    example: "浦东新区",
  })
  fullName!: string;

  @ApiProperty({
    description: "所属城市代码；这一项本身是城市时为 null",
    nullable: true,
    type: String,
    example: "310000",
  })
  cityCode!: string | null;
}
