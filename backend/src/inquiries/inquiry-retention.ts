const INQUIRY_RETENTION_MS = 365 * 24 * 60 * 60 * 1_000;
export const INQUIRY_MAIL_TEMPLATES = ["inquiry.receipt", "inquiry.reply", "inquiry.access_code"];

export function inquiryRetentionCutoff(now = new Date()) {
  return new Date(now.getTime() - INQUIRY_RETENTION_MS);
}
