import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import type { DurationString } from "../../config/app.config";
import { PrismaModule } from "../../prisma/prisma.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtStrategy } from "./jwt.strategy";
import { WechatAuthClient } from "./wechat-auth.client";

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: "jwt" }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>("app.jwtSecret", ""),
        signOptions: {
          expiresIn: config.get<string>(
            "app.jwtExpiresIn",
            "15m",
          ) as DurationString,
        },
      }),
    }),
    // ⚠️ JwtStrategy 要查库（确认账号还在、不被封禁）—— 见 jwt.strategy.ts 的注释
    PrismaModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, WechatAuthClient],
})
export class AuthModule {}
