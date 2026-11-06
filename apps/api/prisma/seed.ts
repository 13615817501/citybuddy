import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const operator = await prisma.user.upsert({
    where: { openid: "seed_operator" },
    update: {},
    create: {
      openid: "seed_operator",
      phone: "13000000000",
      nickname: "运营小助手",
      roles: ["operator", "admin"],
      creditScore: 90,
      city: "上海",
    },
  });

  const host = await prisma.user.upsert({
    where: { openid: "seed_host" },
    update: {},
    create: {
      openid: "seed_host",
      phone: "13100000001",
      nickname: "羽毛球搭子阿强",
      roles: ["member", "host"],
      creditScore: 82,
      city: "上海",
      preferenceTags: ["sports", "outdoor"],
    },
  });

  const member = await prisma.user.upsert({
    where: { openid: "seed_member" },
    update: {},
    create: {
      openid: "seed_member",
      phone: "13100000002",
      nickname: "想运动的小林",
      roles: ["member"],
      creditScore: 65,
      city: "上海",
      preferenceTags: ["sports", "food"],
    },
  });

  // 官方种子活动：冷启动期由 B 端发布
  await prisma.activity.upsert({
    where: { id: "00000000-0000-4000-8000-000000000001" },
    update: {},
    create: {
      id: "00000000-0000-4000-8000-000000000001",
      hostId: operator.id,
      title: "周六滨江羽毛球新手局",
      description: "新手友好，包场地，装备可租。",
      category: "SPORTS",
      tags: ["羽毛球", "新手"],
      city: "上海",
      district: "浦东",
      address: "滨江大道 100 号",
      latitude: 31.226,
      longitude: 121.501,
      scheduledAt: new Date(Date.now() + 3 * 24 * 3600 * 1000),
      durationMinutes: 120,
      capacity: 8,
      feeCents: 4000,
      feeMode: "FIXED",
      isOfficial: true,
    },
  });

  await prisma.activity.upsert({
    where: { id: "00000000-0000-4000-8000-000000000002" },
    update: {},
    create: {
      id: "00000000-0000-4000-8000-000000000002",
      hostId: host.id,
      title: "静安小酒馆探店",
      description: "不拼酒，随便聊，来的都是搭子。",
      category: "FOOD",
      tags: ["探店", "安静"],
      city: "上海",
      district: "静安",
      latitude: 31.229,
      longitude: 121.448,
      scheduledAt: new Date(Date.now() + 5 * 24 * 3600 * 1000),
      durationMinutes: 180,
      capacity: 10,
      feeCents: 12800,
      feeMode: "FIXED",
    },
  });

  await prisma.sensitiveWord.upsert({
    where: { word: "加微信" },
    update: {},
    create: { word: "加微信", category: "TRAFFIC" },
  });

  console.log(
    `seed 完成：运营 ${operator.nickname}、局长 ${host.nickname}、搭子 ${member.nickname}，含 2 个活动与 1 条敏感词`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
