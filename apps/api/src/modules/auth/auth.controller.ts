import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsPhoneNumber, IsString, Length } from 'class-validator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthService, type AuthTokens } from './auth.service';

export class LoginBySmsDto {
  @IsPhoneNumber('CN')
  phone!: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login/sms')
  @ApiOperation({ summary: '手机号验证码登录' })
  loginBySms(@Body() dto: LoginBySmsDto): Promise<AuthTokens> {
    return this.authService.loginWithSms(dto.phone, dto.code);
  }
}
