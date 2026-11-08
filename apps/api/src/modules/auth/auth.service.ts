import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { DurationString } from "../../config/app.config";
import { PrismaService } from "../../prisma/prisma.service";

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  /** 用手机号验证码换取令牌。 */
  async loginWithSms(phone: string, code: string): Promise<AuthTokens> {
    // TODO(spec: user-auth) 接短信服务校验验证码；开发期固定码在非生产环境放行
    if (process.env.NODE_ENV !== "production" && code !== "123456") {
      throw new UnauthorizedException({
        code: "INVALID_SMS_CODE",
        message: "验证码错误",
      });
    }

    const user = await this.prisma.user.upsert({
      where: { phone },
      update: {},
      create: { phone, nickname: `用户${phone.slice(-4)}` },
    });

    return this.issueTokens(user.id, user.roles);
  }

  private issueTokens(userId: string, roles: string[]): AuthTokens {
    const secret = this.config.get<string>("app.jwtSecret", "");
    const expiresIn = this.config.get<string>(
      "app.jwtExpiresIn",
      "15m",
    ) as DurationString;

    const accessToken = this.jwt.sign(
      { sub: userId, roles },
      { secret, expiresIn },
    );
    const refreshToken = this.jwt.sign(
      { sub: userId, typ: "refresh" },
      { secret: `${secret}:refresh`, expiresIn: "7d" as DurationString },
    );

    return { accessToken, refreshToken, expiresIn: 900 };
  }
}
