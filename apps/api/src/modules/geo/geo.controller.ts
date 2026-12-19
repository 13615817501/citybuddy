import { Controller, Get, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../../common/decorators/public.decorator";
import { ALL_DIVISIONS, divisionsOfCity } from "../../common/geo/districts";
import { AdministrativeDivisionDto, DistrictQueryDto } from "./dto/geo.dto";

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
   *
   * ## ⚠️ `cityCode` 是**可选**的（0012）
   *
   * **不传时响应与加这个参数之前逐字节相同** ——
   * C 端登录页与地区选择器都走不传参路径，
   * 它们因此**一个字都不用改**就支持了新城市（字典一加，列表里就有）。
   * 传了则只返回该城市及其区域。
   *
   * **指定了平台不支持的城市 ⇒ 返回空数组**（不报错）：
   * 「这个城市我们不支持」不是一个错误状态，是一个**空结果**。
   */
  @Public()
  @Get("districts")
  @ApiOperation({
    summary: "可选择的行政区划列表（城市与区域）",
    description:
      "平台当前支持的城市与其下属区域，扁平数组，城市在前。" +
      "每项带唯一编码（GB/T 2260）与展示名；区域项的 cityCode 指向所属城市。" +
      "可用 cityCode 参数只取某一个城市及其区域；不传则返回全部。" +
      "指定平台不支持的城市时返回空列表。",
  })
  @ApiOkResponse({
    description: "行政区划列表",
    type: AdministrativeDivisionDto,
    isArray: true,
  })
  districts(@Query() query: DistrictQueryDto): AdministrativeDivisionDto[] {
    const divisions = query.cityCode
      ? divisionsOfCity(query.cityCode)
      : ALL_DIVISIONS;
    return divisions.map((division) => ({
      code: division.code,
      name: division.name,
      fullName: division.fullName,
      // 城市本身没有上级 —— 恒定给 `null`（字段不忽有忽无）
      cityCode: division.cityCode ?? null,
    }));
  }
}
