/**
 * 报名与同行名单。
 *
 * ⚠️ **报名失败有 10 个错误码** —— 前端**按码分支**，不按 HTTP 状态猜
 * （`docs/api/README.md` 的约定）。话术映射见 `@/utils/activity-view` 的
 * `enrollmentErrorMessage`。
 */
import { paths } from "@citybuddy/api-client";
import type {
  ActivityParticipantDto,
  CreateEnrollmentDto,
  EnrollmentDto,
  EnrollmentExportDto,
  MyEnrollmentDto,
} from "@citybuddy/api-client";
import { request } from "./client";

/**
 * 报名请求体（对应后端 `CreateEnrollmentDto`）。
 *
 * ⚠️ **紧急联系人两个字段要么都填、要么都不填** ——
 * 后端对「只带一个」是**拒绝**（`EMERGENCY_CONTACT_REQUIRED`），
 * 不拼半新半旧的联系人（「新名字 + 旧电话」真出事时打过去的是旧号码）。
 *
 * ⚠️ **都不填时后端复用账号上已保存的**；账号上也没存过才拒绝。
 */
export interface EnrollPayload {
  /** 必须为 true —— 未勾选免责协议不得报名 */
  agreementAccepted: true;
  /** 紧急联系人姓名（可省略：复用账号上已保存的） */
  emergencyContactName?: string;
  /** 紧急联系人电话（可省略：复用账号上已保存的） */
  emergencyContactPhone?: string;
}

export const enrollmentApi = {
  /**
   * 报名。
   *
   * ⚠️ **未填的紧急联系人字段不进请求体** ——
   * `uni.request` 会把值为 `undefined` 的字段序列化成字符串 `"undefined"`
   * （D13 踩过的坑，同一条）。
   */
  enroll(activityId: string, payload: EnrollPayload) {
    const body: CreateEnrollmentDto = { agreementAccepted: true };
    if (payload.emergencyContactName) {
      body.emergencyContactName = payload.emergencyContactName;
    }
    if (payload.emergencyContactPhone) {
      body.emergencyContactPhone = payload.emergencyContactPhone;
    }
    return request<EnrollmentDto>(paths.enrollmentByActivity(activityId), {
      method: "POST",
      data: body,
    });
  },

  /**
   * 取消报名 —— **本人**取消自己对该活动的报名（0020）。
   *
   * ⚠️ **与报名同路径不同方法** —— 路径常量复用 `paths.enrollmentByActivity`，
   * **不许在这里手写裸路径**（跨端路径的唯一事实源在 `@citybuddy/api-client`）。
   *
   * ⚠️ **后端会拒的几种情况**（这里不预判，按码给话术）：
   * 活动已开始 → `ENROLLMENT_CANCEL_CLOSED`；
   * 重复取消 → `ENROLLMENT_CANCELLED`（幂等）；
   * 未报名 → `ENROLLMENT_NOT_FOUND`。
   */
  cancel(activityId: string) {
    return request<EnrollmentDto>(paths.enrollmentByActivity(activityId), {
      method: "DELETE",
    });
  },

  /**
   * 我参与的活动列表。
   *
   * ⚠️ **用 `MyEnrollmentDto` 而不是 `EnrollmentDto`** ——
   * 只有这个端点带活动标题与开始时间（0015 / Owner 拍板：拆类型，
   * 不复用 `EnrollmentDto`）⇒ 报名创建/详情响应**不带**这两个字段。
   *
   * ⚠️ `activityTitle` / `activityStartsAt` 可能是 `null` ——
   * 那是「活动已被删除」，前端显示占位「该活动已下架或不存在」。
   */
  listMine() {
    return request<MyEnrollmentDto[]>(paths.myEnrollments, { method: "GET" });
  },

  /**
   * 按活动列报名人。
   *
   * ⚠️ 名单**结构上就不含**紧急联系人（契约 `ActivityParticipantDto`
   * 只有 `userId` / `userNickname` / `userAvatarUrl` / `status` / `createdAt`）——
   * 紧急联系人只对本人与平台可见。
   *
   * ⚠️ **名单里也没有信用分** —— 席格里只显示昵称与头像。
   */
  listParticipants(activityId: string) {
    return request<ActivityParticipantDto[]>(
      paths.enrollmentByActivity(activityId),
      { method: "GET" },
    );
  },

  /**
   * 导出报名表 CSV —— 仅发起人、活动结束后可用。
   *
   * 返回预签名下载链接，前端按平台做下载：
   * - H5：`window.location.href = url`
   * - 小程序：`wx.downloadFile` + `wx.openDocument`
   */
  exportEnrollments(activityId: string) {
    return request<EnrollmentExportDto>(paths.enrollmentExport(activityId), {
      method: "GET",
    });
  },
};
