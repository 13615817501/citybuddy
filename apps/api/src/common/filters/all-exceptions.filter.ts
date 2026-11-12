import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { HttpExceptionFilter } from "./http-exception.filter";

/**
 * 兜底过滤器：捕获所有未处理异常。
 * 规则：日志记全（含堆栈），响应不泄漏内部细节。
 *
 * **HttpException 交给 `HttpExceptionFilter` 处理**（它才产出契约里的错误体）。
 * 这不是多余的绕路 —— Nest 挑全局过滤器时，两个都匹配时**谁先被注册不一定赢**
 * （实测：`@Catch()` 的兜底过滤器会盖掉 `@Catch(HttpException)`，
 * 于是 401 变成了 500）。显式委托就不依赖这个顺序。
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);
  private readonly httpExceptionFilter = new HttpExceptionFilter();

  catch(exception: unknown, host: ArgumentsHost): void {
    if (exception instanceof HttpException) {
      this.httpExceptionFilter.catch(exception, host);
      return;
    }

    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    this.logger.error(
      `未处理异常 ${request.method} ${request.url}`,
      exception instanceof Error ? exception.stack : String(exception),
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "服务暂时不可用，请稍后重试",
      },
    });
  }
}
