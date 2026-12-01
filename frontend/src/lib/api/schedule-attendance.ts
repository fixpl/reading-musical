import { ApiError, apiRequest } from "./client";

export type ScheduleAttendanceReply = "ACCEPTED" | "DECLINED" | "TENTATIVE";

export function submitScheduleAttendance(
  productionId: string,
  event: { id: string; startAt: string; endAt: string },
  status: ScheduleAttendanceReply
) {
  return apiRequest(`/productions/${productionId}/events/${event.id}/attendance`, {
    method: "POST",
    body: JSON.stringify({ status, expectedStartAt: event.startAt, expectedEndAt: event.endAt })
  });
}

export function shouldReloadAttendance(error: unknown) {
  return error instanceof ApiError && (error.code === "ATTENDANCE_TIME_CHANGED" || error.status === 403 || error.status === 404);
}
