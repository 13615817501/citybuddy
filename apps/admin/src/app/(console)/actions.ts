"use server";

import { redirect } from "next/navigation";
import { clearSession } from "@/lib/session";

/** 退出登录 —— 清会话 cookie 后回登录页。 */
export async function logout(): Promise<void> {
  await clearSession();
  redirect("/login");
}
