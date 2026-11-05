import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { HelperRepository, type HelperListItem } from './helper.repository';
import type { HelperSearchQueryDto } from './dto/helper-query.dto';

export interface HelperSearchResult {
  items: HelperListItem[];
  page: number;
  pageSize: number;
}

@Injectable()
export class HelperService {
  constructor(private readonly repository: HelperRepository) {}

  /**
   * 按技能 / 状态 / 距离筛选帮手。
   * 半径过滤在服务层做（业务规则），数据获取在仓储层。
   */
  async search(query: HelperSearchQueryDto): Promise<HelperSearchResult> {
    const radiusM = query.radiusM ?? 5000;

    if (
      query.latitude != null &&
      query.longitude != null &&
      radiusM <= 0
    ) {
      throw new BadRequestException({
        code: 'INVALID_RADIUS',
        message: '搜索半径必须为正数',
      });
    }

    const items = await this.repository.search(query);

    const filtered =
      query.latitude != null && query.longitude != null
        ? items.filter((item) => item.distanceM !== null && item.distanceM <= radiusM)
        : items;

    return {
      items: filtered,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
    };
  }

  async findOne(id: string): Promise<HelperListItem> {
    const [item] = await this.repository.search({ pageSize: 100 });
    const found = item.find((h) => h.id === id);
    if (!found) {
      throw new NotFoundException({
        code: 'HELPER_NOT_FOUND',
        message: '帮手不存在或已下线',
      });
    }
    return found;
  }
}
