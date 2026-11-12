import { Body, Controller, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/decorators/current-user.decorator";
import { DiscoverDto } from "./dto/discovery.dto";
import { DiscoveryService } from "./discovery.service";

@ApiTags("discovery")
@ApiBearerAuth()
@Controller("discovery")
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Post()
  @ApiOperation({
    summary: "AI 找局",
    description:
      "自然语言描述需求，返回匹配活动与匹配理由；AI 不可用时自动降级为条件筛选。",
  })
  discover(@CurrentUser() user: AuthUser, @Body() dto: DiscoverDto) {
    return this.discoveryService.discover(user?.id, dto);
  }
}
