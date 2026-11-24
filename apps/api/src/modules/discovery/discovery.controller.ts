import { Body, Controller, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/decorators/current-user.decorator";
import { DiscoverDto } from "./dto/discovery.dto";
import { DiscoveryResultDto } from "./dto/discovery-result.dto";
import { DiscoveryService } from "./discovery.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { MEMBER_ROLES } from "../../common/constants/roles";

@ApiTags("discovery")
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller("discovery")
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Post()
  @ApiOperation({
    summary: "AI 找局",
    description:
      "自然语言描述需求，返回匹配活动与匹配理由；AI 不可用时自动降级为条件筛选。",
  })
  @ApiOkResponse({
    description: "匹配结果与降级标记",
    type: DiscoveryResultDto,
  })
  discover(@CurrentUser() user: AuthUser, @Body() dto: DiscoverDto) {
    // roles 传给限流闸 —— 运营号不受限流约束（见 rate-limit.service.ts）
    return this.discoveryService.discover(user?.id, dto, user?.roles ?? []);
  }
}
