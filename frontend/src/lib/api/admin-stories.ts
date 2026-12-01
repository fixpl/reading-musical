import { apiRequest, uploadSignedObject, type SignedObjectRequest } from "./client";
import { fileSha256Checksum } from "./checksum";
import { assertCurrentSession, type ClientSession } from "./session";
import type { PendingShowcaseImage } from "./showcase-image-upload";
import type { PublicStory, StoryTextBlock } from "./stories";

export type DraftBlock = StoryTextBlock | { type: "image"; assetId: string; alt: string };
export type StoryDraft = {
  title: string; summary: string; coverAssetId: string | null; coverAlt: string;
  blocks: DraftBlock[]; youtubeUrl: string; relatedProductionId: string | null;
};

type StoryState = {
  id: string; revision: number; publishedAt: string | null;
  updatedAt: string; deletedAt: string | null; hasDraftChanges: boolean;
};
export type AdminStory = StoryState & { draft: StoryDraft };
export type StoryRow = StoryState & Pick<StoryDraft, "title" | "summary">;
export type StoryAction = "publish" | "unpublish" | "trash" | "restore";
export const storyAdminPath = "/admin/stories";

export function newStoryDraft(): StoryDraft {
  return { title: "", summary: "", coverAssetId: null, coverAlt: "", blocks: [{ type: "paragraph", text: "" }], youtubeUrl: "", relatedProductionId: null };
}
export function storyStateLabel(story: StoryState) {
  if (story.deletedAt) return "휴지통";
  if (!story.publishedAt) return "비공개";
  return story.hasDraftChanges ? "공개 중 · 수정 초안 있음" : "공개 중";
}
export function loadAdminStory(id: string, session: ClientSession) {
  return apiRequest<AdminStory>(`${storyAdminPath}/${encodeURIComponent(id)}`, { session });
}
export function saveAdminStory(existing: AdminStory | null, draft: StoryDraft, session: ClientSession) {
  const path = existing ? `${storyAdminPath}/${encodeURIComponent(existing.id)}` : storyAdminPath;
  return apiRequest<AdminStory>(path, {
    method: existing ? "PUT" : "POST", session,
    body: JSON.stringify(existing ? { expectedRevision: existing.revision, draft } : { draft })
  });
}
export function changeStoryState(story: StoryState, action: StoryAction, session: ClientSession) {
  return apiRequest<AdminStory>(`${storyAdminPath}/${encodeURIComponent(story.id)}/${action}`, {
    method: "POST", body: JSON.stringify({ expectedRevision: story.revision }), session
  });
}
export function storyPhotoIds(draft: StoryDraft) {
  const ids = draft.blocks.flatMap((item) => item.type === "image" ? [item.assetId] : []);
  if (draft.coverAssetId) ids.push(draft.coverAssetId);
  return [...new Set(ids)];
}

/** Successful uploads remain attached to the local selection if saving the draft must be retried. */
export async function uploadStoryPhotos(draft: StoryDraft, pending: Map<string, PendingShowcaseImage>, session: ClientSession) {
  const ids = new Map<string, string>();
  for (const id of storyPhotoIds(draft).filter((value) => value.startsWith("local:"))) {
    const image = pending.get(id);
    if (!image) throw new Error("사진을 다시 선택해 주세요.");
    assertCurrentSession(image.session);
    if (!image.uploadedAssetId) {
      const checksum = await fileSha256Checksum(image.file);
      const ticket = await apiRequest<{ asset: { id: string }; upload: SignedObjectRequest }>("/assets", {
        method: "POST", session, body: JSON.stringify({
          purpose: "STORY_IMAGE", fileName: image.file.name, mimeType: image.mimeType, size: image.file.size, checksum
        })
      });
      await uploadSignedObject(ticket.upload, image.file, image.mimeType, { session });
      image.uploadedAssetId = ticket.asset.id;
    }
    ids.set(id, image.uploadedAssetId);
  }
  return {
    ...draft,
    coverAssetId: draft.coverAssetId ? ids.get(draft.coverAssetId) ?? draft.coverAssetId : null,
    blocks: draft.blocks.map((b) => b.type === "image" ? { ...b, assetId: ids.get(b.assetId) ?? b.assetId } : b)
  };
}
export function storyPreview(draft: StoryDraft, urls: Record<string, string>, youtubeId: string | null): PublicStory {
  return {
    id: "preview", title: draft.title || "제목 없는 이야기", summary: draft.summary, coverAlt: draft.coverAlt,
    coverUrl: draft.coverAssetId ? urls[draft.coverAssetId] || null : null, publishedAt: null,
    blocks: draft.blocks.map((block) => block.type === "image" ? { type: block.type, url: urls[block.assetId] || "", alt: block.alt } : block),
    youtubeId, relatedProduction: null
  };
}
