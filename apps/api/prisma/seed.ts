import { PrismaClient, UserRole, HelperStatus } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const admin = await prisma.user.upsert({
    where: { phone: '13000000000' },
    update: {},
    create: {
      phone: '13000000000',
      nickname: '管理员',
      roles: [UserRole.ADMIN, UserRole.USER],
    },
  });

  const helper = await prisma.user.upsert({
    where: { phone: '13100000001' },
    update: {},
    create: {
      phone: '13100000001',
      nickname: '李师傅',
      roles: [UserRole.HELPER, UserRole.USER],
      status: HelperStatus.AVAILABLE,
    },
  });

  await prisma.helperProfile.upsert({
    where: { userId: helper.id },
    update: {},
    create: {
      userId: helper.id,
      skills: ['moving', 'cleaning'],
      bio: '十年搬家经验，可拆装家具。',
      rating: 4.8,
      ratingCount: 32,
      radiusM: 8000,
      latitude: 31.2304,
      longitude: 121.4737,
    },
  });

  console.log('seed 完成：管理员 13000000000，帮手 13100000001');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
