import {
  HttpStatus,
  UnprocessableEntityException,
  ValidationPipe,
} from "@nestjs/common";

/**
 * 全局参数校验管道（工厂函数）。
 *
 * **为什么抽成工厂**：单测要断言「缺字段时错误响应里带 `field`」，
 * 如果测试里另抄一份配置，测试就可能在保护一套**生产里并不存在**的行为 ——
 * 配置一漂移，测试还照样绿。单一事实源：生产用的就是被测的那一份。
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
    // 参数校验失败返回 **422 / VALIDATION_ERROR**。
    // Nest 的默认值是 400 / BAD_REQUEST —— 而 `docs/api/README.md` 的错误码表
    // 写的是「VALIDATION_ERROR → 422」。前端按 error.code 分支，
    // 写成 400 的话前端根本不会写那个分支，契约就断在这里。
    // 统一的代价是所有接口的校验失败状态码一起变（没有前端消费方，改动安全）。
    errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    exceptionFactory: (errors) =>
      new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "请求参数不合法",
        details: errors.map((error) => ({
          field: error.property,
          constraints: Object.values(error.constraints ?? {}),
        })),
      }),
  });
}
