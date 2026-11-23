import { PATH_METADATA, METHOD_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { ROLES_KEY } from "../src/common/decorators/roles.decorator";
import { AdminController } from "../src/modules/admin/admin.controller";
import { ReportController } from "../src/modules/report/report.controller";

/**
 * 举报记录的可见性（0008c-1，任务 4.3）。
 *
 * ⚠️ **为什么这条要用「结构断言」而不是「接口断言」**：
 * 举报人身份一旦泄露，被举报的人就知道是谁举报的 ——
 * 那会让人不敢举报（尤其是举报骚扰团长这类需要勇气的场景）。
 * 这个保证落在**「只有运营能读举报列表」**上，
 * 所以断言的对象是**路由与守卫的结构**，不是某次请求的返回。
 */
describe("举报记录的可见性", () => {
  it("运营侧的举报列表被角色守卫挡着（只有 operator / admin 能读）", () => {
    const roles = Reflect.getMetadata(ROLES_KEY, AdminController) as
      string[] | undefined;

    expect(roles).toBeDefined();
    expect(roles).toEqual(expect.arrayContaining(["operator", "admin"]));
  });

  it("C 端的举报控制器**只有提交**，没有列表 / 查询入口", () => {
    const proto = ReportController.prototype as unknown as Record<
      string,
      unknown
    >;
    const methods = Object.getOwnPropertyNames(proto).filter(
      (name) => name !== "constructor",
    );

    for (const name of methods) {
      const handler = proto[name] as unknown as Record<string, unknown>;
      // 每个 handler 都必须带 HTTP 方法元数据（说明它是一个端点）
      const httpMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
        RequestMethod | undefined;
      if (httpMethod === undefined) continue;

      // ⚠️ **只允许 POST** —— 一旦有人加了 GET/DELETE 类的读端点，
      // 举报人身份就会从 C 端漏出去。
      expect(httpMethod).toBe(RequestMethod.POST);
    }
  });

  it("C 端举报控制器确实有提交端点（不是空的）", () => {
    const proto = ReportController.prototype as unknown as Record<
      string,
      unknown
    >;
    const submit = proto.submit as unknown as Record<string, unknown>;

    expect(Reflect.getMetadata(METHOD_METADATA, submit)).toBe(
      RequestMethod.POST,
    );
    // 路径前缀挂在**控制器类**上（`@Controller("reports")`），
    // 方法上的 `@Post()` 是 `/`
    expect(Reflect.getMetadata(PATH_METADATA, ReportController)).toBe(
      "reports",
    );
  });
});
