/**
 * 提交举报。
 *
 * ⚠️ **只有提交，没有查询** —— 举报记录只能被运营看到
 * （列表在 `GET /admin/reports`，受角色守卫保护）。
 * C 端一旦有了「我的举报」这类读端点，举报人身份就会从 C 端漏出去。
 */
import { paths } from "@citybuddy/api-client";
import type { CreateReportDto } from "@citybuddy/api-client";
import { request } from "./client";

export const reportApi = {
  /**
   * 提交一条举报。
   *
   * @param targetType "activity" = 举报活动；"user" = 举报用户
   *                   （举报团长滥用联系方式时传 "user"）
   */
  submit(payload: CreateReportDto) {
    return request<{ id: string; status: string }>(paths.reports, {
      method: "POST",
      data: payload,
    });
  },
};
