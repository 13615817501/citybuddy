import { Body, Controller, Get, Put } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/decorators/current-user.decorator";
import {
  EmergencyContactDto,
  UpdateEmergencyContactDto,
} from "./dto/emergency-contact.dto";
import { EmergencyContactService } from "./emergency-contact.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";

@ApiTags("emergency-contacts")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("emergency-contacts")
export class EmergencyContactController {
  constructor(
    private readonly emergencyContactService: EmergencyContactService,
  ) {}

  /**
   * 本人回读自己的紧急联系人。
   *
   * **明文只在这里出现**（本人视角）。名单、他人视角都拿不到。
   */
  @Get("me")
  @ApiOperation({ summary: "查看我的紧急联系人（仅本人可见）" })
  @ApiOkResponse({ description: "紧急联系人", type: EmergencyContactDto })
  mine(@CurrentUser() user: AuthUser) {
    return this.emergencyContactService.mine(user.id);
  }

  /**
   * 本人设置 / 更新紧急联系人。
   *
   * **userId 从令牌取** —— 请求体里没有 userId，所以这个接口**改不了别人的**。
   */
  @Put("me")
  @ApiOperation({ summary: "设置 / 更新我的紧急联系人（仅本人可写）" })
  @ApiOkResponse({
    description: "保存后的紧急联系人",
    type: EmergencyContactDto,
  })
  save(@CurrentUser() user: AuthUser, @Body() dto: UpdateEmergencyContactDto) {
    return this.emergencyContactService.save(user.id, dto);
  }
}
