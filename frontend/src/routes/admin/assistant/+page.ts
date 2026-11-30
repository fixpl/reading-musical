import { redirect } from "@sveltejs/kit";

// 저장한 할 일과 이전 즐겨찾기에서도 같은 우측 채팅을 연다.
export function load() {
  redirect(307, "/admin?assistant=open");
}
