import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength, MinLength } from "class-validator";

/**
 * 设置 / 更新紧急联系人的请求体。
 *
 * **只接受本人的** —— userId 从令牌取，不从请求体取（否则就是「改别人的」了）。
 */
export class UpdateEmergencyContactDto {
  @ApiProperty({ maxLength: 30, description: "紧急联系人姓名（加密存储）" })
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  name!: string;

  @ApiProperty({ maxLength: 20, description: "紧急联系人电话（加密存储）" })
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  phone!: string;
}

/**
 * 紧急联系人（响应体）。
 *
 * **明文只出现在两个地方**：本人查自己的紧急联系人、平台按用户查。
 * 其余场合（报名记录、他人视角）一律不返回这个对象。
 */
export class EmergencyContactDto {
  @ApiProperty({ description: "紧急联系人姓名（仅本人与平台可见）" })
  name!: string;

  @ApiProperty({ description: "紧急联系人电话（仅本人与平台可见）" })
  phone!: string;
}
