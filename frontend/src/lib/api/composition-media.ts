import { apiRequest, uploadSignedObject } from "$lib/api/client";
import type { CompositionBoard, MediaSlot } from "$lib/domain/composition";
import { mimeFor } from "$lib/domain/video-match";

/** 파일을 올리고(저장소에 직접 업로드) 자료 id를 돌려준다. */
export async function uploadMediaFile(pid: string, file: File): Promise<{ assetId: string; mime: string }> {
  const mime = mimeFor(file);
  const created = await apiRequest<{ asset: { id: string }; upload: { url: string; method?: string } }>("/assets", {
    method: "POST", body: JSON.stringify({ purpose: "CUE_MEDIA", productionId: pid, fileName: file.name, mimeType: mime, size: file.size })
  });
  await uploadSignedObject(created.upload, file, mime);
  return { assetId: created.asset.id, mime };
}

export const slotForMime = (mime: string): Exclude<MediaSlot, "SOURCE" | "SCORE"> => (mime.startsWith("audio/") ? "MUSIC" : "BACKGROUND");

/**
 * 올린 자료를 장면에 연결한다. 같은 종류가 이미 있으면 새 파일로 교체하고, 없으면 새로 붙인다.
 * 앞선 연결이 구성 개정 번호를 올리므로 저장 직전에 최신 구성을 읽는다.
 */
export async function linkMedia(pid: string, sectionId: string, assetId: string, slot: MediaSlot, label: string): Promise<string> {
  const base = `/productions/${pid}/composition`;
  const board = await apiRequest<CompositionBoard>(base);
  const section = board.sections.find((candidate) => candidate.id === sectionId);
  if (!section) throw new Error("장면을 찾을 수 없습니다. 구성을 새로고침해 주세요.");
  const existing = section.media.find((media) => media.slot === slot);
  const body = { expectedRevision: board.revision, assetId, slot, label };
  if (existing) {
    await apiRequest(`${base}/sections/${section.id}/media/${existing.id}`, { method: "PATCH", body: JSON.stringify(body) });
  } else {
    await apiRequest(`${base}/sections/${section.id}/media`, {
      method: "POST", body: JSON.stringify({ ...body, loop: slot !== "SCORE", volume: slot === "BACKGROUND" ? 0 : slot === "MUSIC" ? 0.6 : 1, ...(section.timing.durationMs && slot !== "SCORE" ? { durationMs: section.timing.durationMs } : {}) })
    });
  }
  return section.title;
}
