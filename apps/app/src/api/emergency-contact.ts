/**
 * 本人的紧急联系人。
 *
 * ⚠️ **404 是正常状态，不是失败** ——
 * 账号上没存过时后端返回 `EMERGENCY_CONTACT_NOT_FOUND`（404），
 * 意思是「还没填过」，**不是**「请求失败」。
 * （`0008a-1` 踩过「把失败显示成没有数据」的坑：两件事必须分开。）
 */
import { paths } from "@citybuddy/api-client";
import type { EmergencyContactDto } from "@citybuddy/api-client";
import { ApiError, request } from "./client";

/** 账号上**有没有**已保存的紧急联系人。 */
export interface MyEmergencyContact {
  /** 有没有存过 */
  saved: boolean;
  /** 存过的紧急联系人（没存过时是 null） */
  contact: EmergencyContactDto | null;
  /**
   * **读取本身失败了吗**（网络 / 401 等）。
   *
   * ⚠️ **「没存过」与「查不了」是两件事** —— 都归到 `saved: false`
   * 会让「其实存过」的用户被迫重填。→ 页面据此提示「无法确认账号上的紧急联系人」，
   * 但**不阻断报名**（后端会兜）。
   */
  failed: boolean;
}

export const emergencyContactApi = {
  /**
   * 读回本人已保存的紧急联系人。
   *
   * ⚠️ **只回「有没有」，不回明文** ——
   * 明文只在**本人视角**由后端返回，但把它填进报名表单的输入框
   * = 让明文在屏幕上多停一会儿。
   * → 表单只显示「将使用账号上已保存的紧急联系人」这个**事实**。
   */
  async mine(): Promise<MyEmergencyContact> {
    try {
      const contact = await request<EmergencyContactDto>(
        paths.emergencyContactsMe,
        { method: "GET" },
      );
      return { saved: true, contact, failed: false };
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "EMERGENCY_CONTACT_NOT_FOUND"
      ) {
        // 账号上就是没存过 —— **正常状态**。
        return { saved: false, contact: null, failed: false };
      }
      return { saved: false, contact: null, failed: true };
    }
  },
};
