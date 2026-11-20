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
  SecretCodeDto,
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
   * 按活动列报名人。
   *
   * ⚠️ 名单**结构上就不含**紧急联系人与入场暗号（契约 `ActivityParticipantDto`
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
   * 本人的入队暗号。
   *
   * ⚠️ 报名成功的响应里**已经带了** `secretCode` —— 这个端点是兜底用的
   * （报名响应没带暗号时再取一次）。
   */
  getSecretCode(enrollmentId: string) {
    return request<SecretCodeDto>(paths.secretCode(enrollmentId), {
      method: "GET",
    });
  },
};
