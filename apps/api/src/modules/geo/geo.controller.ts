import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../../common/decorators/public.decorator";
import { ALL_DIVISIONS } from "../../common/geo/districts";
import { AdministrativeDivisionDto } from "./dto/geo.dto";

@ApiTags("geo")
@Controller("geo")
export class GeoController {
  /**
   * 可选的行政区划列表（城市与其下属区域，扁平，城市在前）。
   *
   * **为什么 `@Public()`**：C 端的授权登录页在**拿到令牌之前**就要用它选常住区 ——
   * 「先登录才能选常住区」是本末倒置。
   *
   * **为什么原样吐出字典**：字典本身就是扁平的（`ALL_DIVISIONS` 一个数组），
   * 「谁是城市」由「有没有 `cityCode`」表达，不需要在接口层再做一次判断。
   */
  @Public()
  @Get("districts")
  @ApiOperation({
    summary: "可选择的行政区划列表（城市与区域）",
    description:
      "平台当前支持的城市与其下属区域，扁平数组，城市在前。" +
      "每项带唯一编码（GB/T 2260）与展示名；区域项的 cityCode 指向所属城市。",
  })
  @ApiOkResponse({
    description: "行政区划列表",
    type: AdministrativeDivisionDto,
    isArray: true,
  })
  districts(): AdministrativeDivisionDto[] {
    return ALL_DIVISIONS.map((division) => ({
      code: division.code,
      name: division.name,
      fullName: division.fullName,
      // 城市本身没有上级 —— 恒定给 `null`（字段不忽有忽无）
      cityCode: division.cityCode ?? null,
    }));
  }
}
