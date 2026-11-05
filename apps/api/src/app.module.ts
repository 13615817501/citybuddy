import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { appConfig } from './config/app.config';
import { databaseConfig } from './config/database.config';
import { HealthModule } from './modules/health/health.module';
import { HelperModule } from './modules/helper/helper.module';
import { AuthModule } from './modules/auth/auth.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [appConfig, databaseConfig],
      envFilePath: ['.env', '../../.env'],
      validationSchema: appConfig.validationSchema,
    }),
    AuthModule,
    HelperModule,
    HealthModule,
  ],
  providers: [
    // 默认全部接口需要鉴权；公开接口用 @Public() 显式放行
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
