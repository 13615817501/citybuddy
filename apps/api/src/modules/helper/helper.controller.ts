import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HelperSearchQueryDto } from './dto/helper-query.dto';
import { HelperService, type HelperSearchResult } from './helper.service';

@ApiTags('helpers')
@Controller('helpers')
export class HelperController {
  constructor(private readonly helperService: HelperService) {}

  @Get()
  @ApiOperation({ summary: '按技能 / 状态 / 距离搜索帮手' })
  @ApiOkResponse({ description: '帮手列表' })
  search(@Query() query: HelperSearchQueryDto): Promise<HelperSearchResult> {
    return this.helperService.search(query);
  }

  @Get(':id')
  @ApiOperation({ summary: '查看帮手详情' })
  findOne(@Param('id') id: string): Promise<HelperListItem> {
    return this.helperService.findOne(id);
  }
}

// 类型再导出，避免调用方从深路径 import
type HelperListItem = import('./helper.repository').HelperListItem;
