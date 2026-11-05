import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * 把 Nest 的 HttpException 统一成契约里的错误响应体：
 *   { error: { code, message, details? } }
 */
@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: HttpException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const status = exception.getStatus();

    const payload = exception.getResponse();
    const body =
      typeof payload === 'string'
        ? { code: httpCode(status), message: payload }
        : {
            code: (payload as { code?: string }).code ?? httpCode(status),
            message:
              (payload as { message?: string | string[] }).message ??
              '请求处理失败',
            details: (payload as { details?: unknown }).details,
          };

    this.logger.warn(`${request.method} ${request.url} -> ${status} ${body.code}`);

    response.status(status).json({ error: body });
  }
}

function httpCode(status: number): string {
  return HttpStatus[status] ?? 'UNKNOWN_ERROR';
}
