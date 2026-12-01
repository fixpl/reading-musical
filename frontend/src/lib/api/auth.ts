import { clearSwr } from "./swr";
import { ApiError, apiRequest, clearTokens, getAccessToken } from "./client";
import { assertCurrentSession, captureSession, isCurrentSession, subscribeSession } from "./session";

export type PlatformRole = "SUPER_ADMIN" | "ORG_ADMIN" | "MEMBER";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  profileType: string;
  profileComplete: boolean;
  platformRole: PlatformRole;
  photoAssetId?: string | null;
};

let cachedUser: CurrentUser | null = null;
let cachedToken: string | null = null;
subscribeSession(() => { cachedUser = null; cachedToken = null; });

export function isAdminRole(role: PlatformRole | undefined | null) {
  return role === "SUPER_ADMIN" || role === "ORG_ADMIN";
}

export function homePathFor(role: PlatformRole | undefined | null) {
  return role === "SUPER_ADMIN" ? "/admin" : "/app";
}

export async function fetchCurrentUser(options: { fresh?: boolean } = {}) {
  if (typeof localStorage === "undefined") {
    return null;
  }
  const session = captureSession();
  const token = getAccessToken();
  if (!token) {
    cachedUser = null;
    cachedToken = null;
    return null;
  }
  if (!options.fresh && cachedUser && cachedToken === token) {
    return cachedUser;
  }
  try {
    const user = await apiRequest<CurrentUser>("/auth/me", { session });
    assertCurrentSession(session);
    cachedUser = user;
    cachedToken = getAccessToken();
    return cachedUser;
  } catch (error) {
    if (!isCurrentSession(session)) return null;
    cachedUser = null;
    cachedToken = null;
    // 인증이 끝난 경우(401)에만 비로그인으로 보고, 5xx·네트워크 오류는 호출부가 다시 시도할 수 있게 던진다.
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function logout() {
  const session = captureSession();
  try {
    await apiRequest("/auth/refresh/logout", { method: "POST", session });
  } catch {
    // 세션이 이미 만료된 경우에도 로컬 정리는 진행한다.
  }
  if (clearTokens(session)) {
    clearSwr();
    cachedUser = null;
    cachedToken = null;
    return true;
  }
  return false;
}
