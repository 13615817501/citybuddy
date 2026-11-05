import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { HelperService } from '../src/modules/helper/helper.service';
import { HelperRepository } from '../src/modules/helper/helper.repository';

describe('HelperService', () => {
  let service: HelperService;

  const repository = {
    search: jest.fn(),
  } as unknown as HelperRepository;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [HelperService, { provide: HelperRepository, useValue: repository }],
    }).compile();

    service = moduleRef.get(HelperService);
  });

  it('半径非法时应拒绝请求', async () => {
    await expect(
      service.search({ latitude: 31.2, longitude: 121.4, radiusM: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('应过滤掉超出半径的帮手', async () => {
    repository.search = jest.fn().mockResolvedValue([
      { id: 'a', distanceM: 1000 },
      { id: 'b', distanceM: 9000 },
    ]) as never;

    const result = await service.search({
      latitude: 31.2,
      longitude: 121.4,
      radiusM: 5000,
    });

    expect(result.items.map((i) => i.id)).toEqual(['a']);
  });

  it('没有坐标时不过滤距离', async () => {
    repository.search = jest.fn().mockResolvedValue([
      { id: 'a', distanceM: 9000 },
    ]) as never;

    const result = await service.search({ radiusM: 5000 });
    expect(result.items).toHaveLength(1);
  });
});
