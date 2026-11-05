import { ValidationPipe, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { RequestLoggingInterceptor } from './common/interceptors/request-logging.interceptor';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');

  // 1. 先校验环境变量 —— 配置缺失要早失败，而不是运行到一半才报错
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  // 2. 安全与解析
  app.use(helmet());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // 3. 全局过滤器与拦截器
  app.useGlobalFilters(new HttpExceptionFilter(), new AllExceptionsFilter());
  app.useGlobalInterceptors(new RequestLoggingInterceptor());

  // 4. CORS
  const config = app.get(ConfigService);
  const origins = config.get<string[]>('app.corsOrigins', []);
  app.enableCors({ origin: origins, credentials: true });

  // 5. Swagger
  const swaggerConfig = new DocumentBuilder()
    .setTitle('CityBuddy API')
    .setDescription('同城互助平台业务后端')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  // 6. 监听
  const port = config.get<number>('app.port', 3000);
  const prefix = config.get<string>('app.apiPrefix', '/api/v1');
  app.setGlobalPrefix(prefix, { exclude: ['health', 'api/docs'] });

  await app.listen(port);
  logger.log(`CityBuddy API 已启动: http://localhost:${port}${prefix}`);
  logger.log(`Swagger 文档: http://localhost:${port}/api/docs`);
}

void bootstrap();
