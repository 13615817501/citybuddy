-- AlterTable
ALTER TABLE "activities" ADD COLUMN     "city_code" VARCHAR(12),
ADD COLUMN     "district_code" VARCHAR(12);

-- 回填存量活动的行政区划代码（GB/T 2260）。
--
-- 中文名列保留原样（展示与 AI 理由文案用），编码列新增用于结构过滤与排序。
-- 「临港」不是行政区（浦东新片区功能区），归 310115。
UPDATE "activities" SET "city_code" = '310000';

UPDATE "activities" SET "district_code" = '310101' WHERE "district" = '黄浦';
UPDATE "activities" SET "district_code" = '310104' WHERE "district" = '徐汇';
UPDATE "activities" SET "district_code" = '310106' WHERE "district" = '静安';
UPDATE "activities" SET "district_code" = '310109' WHERE "district" = '虹口';
UPDATE "activities" SET "district_code" = '310110' WHERE "district" = '杨浦';
UPDATE "activities" SET "district_code" = '310115' WHERE "district" IN ('浦东', '临港');
