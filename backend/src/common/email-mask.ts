/** 알림 메일에 새 주소 전체를 싣지 않는다. */
export function maskEmail(value: string) {
  const [local, domain = ""] = value.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}
