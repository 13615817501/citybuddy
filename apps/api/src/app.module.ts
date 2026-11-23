import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { RolesGuard } from "./common/guards/roles.guard";
import { appConfig, validateEnv } from "./config/app.config";
import { databaseConfig } from "./config/database.config";
import { PrismaModule } from "./prisma/prisma.module";
import { ActivityModule } from "./modules/activity/activity.module";
import { ActivityFeedbackModule } from "./modules/activity-feedback/activity-feedback.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AuthModule } from "./modules/auth/auth.module";
import { DiscoveryModule } from "./modules/discovery/discovery.module";
import { EmergencyContactModule } from "./modules/emergency-contact/emergency-contact.module";
import { EnrollmentModule } from "./modules/enrollment/enrollment.module";
import { GeoModule } from "./modules/geo/geo.module";
import { HealthModule } from "./modules/health/health.module";
import { ReportModule } from "./modules/report/report.module";
import { UserModule } from "./modules/user/user.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [appConfig, databaseConfig],
      envFilePath: [".env", "../../.env"],
      // 用 validate 而不是 validationSchema —— 后者只接受 Joi schema，
      // 传 Zod 会让应用启动即崩（详见 validateEnv 的注释）
      validate: validateEnv,
    }),
    PrismaModule,
    AuthModule,
    ActivityModule,
    ActivityFeedbackModule,
    EnrollmentModule,
    EmergencyContactModule,
    DiscoveryModule,
    AdminModule,
    HealthModule,
    UserModule,
    GeoModule,
    // 用户提交举报（C 端）—— 运营侧的处理在 AdminModule 里
    ReportModule,
  ],
  providers: [
    // 默认全部接口需要鉴权；公开接口用 @Public() 显式放行
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
