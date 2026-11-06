import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsArray,
  IsEnum,
  IsInt,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export enum ActivityCategoryDto {
  SPORTS = "sports",
  FOOD = "food",
  OUTDOOR = "outdoor",
  CULTURE = "culture",
  BOARDGAME = "boardgame",
  STUDY = "study",
  OTHER = "other",
}

export enum ActivityStatusDto {
  DRAFT = "draft",
  OPEN = "open",
  FULL = "full",
  ONGOING = "ongoing",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
  OFFLINE = "offline",
}

export enum FeeModeDto {
  FREE = "free",
  AA = "aa",
  FIXED = "fixed",
}

/** 广场列表查询。 */
export class ActivityQueryDto {
  @ApiPropertyOptional({ enum: ActivityCategoryDto })
  @IsOptional()
  @IsEnum(ActivityCategoryDto)
  category?: ActivityCategoryDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  city?: string;

  @ApiPropertyOptional({ description: "开始日期 YYYY-MM-DD" })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  keyword?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ default: 10000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(50_000)
  radiusM?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

/** 发局请求。 */
export class CreateActivityDto {
  @ApiProperty({ maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  coverUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ enum: ActivityCategoryDto })
  @IsEnum(ActivityCategoryDto)
  category!: ActivityCategoryDto;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  city!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsLatitude()
  latitude!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsLongitude()
  longitude!: number;

  @ApiProperty({ description: "ISO8601 时间" })
  @IsISO8601()
  scheduledAt!: string;

  @ApiPropertyOptional({ default: 120 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(1440)
  durationMinutes?: number;

  @ApiProperty({ minimum: 2, maximum: 500 })
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(500)
  capacity!: number;

  @ApiPropertyOptional({ enum: FeeModeDto, default: FeeModeDto.FREE })
  @IsOptional()
  @IsEnum(FeeModeDto)
  feeMode?: FeeModeDto;

  @ApiPropertyOptional({ description: "费用（分）；AA 模式为人均" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  feeCents?: number;
}

/** 取消活动请求。 */
export class CancelActivityDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
