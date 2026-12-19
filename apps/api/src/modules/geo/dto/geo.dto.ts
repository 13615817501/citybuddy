import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, Matches } from "class-validator";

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

/**
 * `GET /geo/districts` 的查询参数。
 *
 * ⚠️ **`cityCode` 是可选的**（0012）：
 * 不传时返回**平台支持的全部城市与其区域**（与加这个参数之前**逐字节相同**）——
 * C 端登录页与地区选择器都走不传参路径，它们因此**一个字都不用改**就支持了新城市。
 * 传了则只返回该城市及其区域。
 *
 * ⚠️ **参数名用编码而不是中文名**：
 * 字典的**主键是编码**，而中文名会重名 —— 用编码做过滤键与 `code` 一致，
 * 不引入第二套标识。
 */
export class DistrictQueryDto {
  @ApiPropertyOptional({
    description:
      "只取该城市及其区域；不传则返回平台支持的全部城市与区域。" +
      "传了平台不支持的城市编码时返回空列表。",
    example: "330100",
  })
  @IsOptional()
  @Matches(/^\d{6}$/, { message: "行政区划代码必须是 6 位数字" })
  cityCode?: string;
}
