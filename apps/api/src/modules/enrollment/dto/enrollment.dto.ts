import { ApiProperty } from "@nestjs/swagger";
import { IsBoolean, IsString, MaxLength, MinLength } from "class-validator";

export class CreateEnrollmentDto {
  @ApiProperty({ maxLength: 30, description: "紧急联系人姓名" })
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  emergencyContactName!: string;

  @ApiProperty({ maxLength: 20, description: "紧急联系人电话（加密存储）" })
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  emergencyContactPhone!: string;

  @ApiProperty({
    description: "必须为 true —— 未勾选《线下活动安全免责协议》不得报名",
  })
  @IsBoolean()
  agreementAccepted!: boolean;
}
