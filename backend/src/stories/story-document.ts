import { BadRequestException } from "@nestjs/common";
import { isUUID } from "class-validator";
import { showcaseText } from "../showcase/showcase-document";

type StoryTextBlock = { type: "paragraph" | "heading" | "quote"; text: string };
type StoryImageBlock = { type: "image"; assetId: string; alt: string };
export type StoryBlock = StoryTextBlock | StoryImageBlock;
export type StoryDocument = {
  title: string; summary: string; coverAssetId: string | null; coverAlt: string;
  blocks: StoryBlock[]; youtubeUrl: string; relatedProductionId: string | null;
};

function optionalId(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !isUUID(value)) throw new BadRequestException("선택한 파일이나 공연을 다시 확인해 주세요");
  return value;
}

export function youtubeId(value: string): string | null {
  if (!value) return null;
  let url: URL;
  try { url = new URL(value); } catch { throw invalidVideo(); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) throw invalidVideo();
  const host = url.hostname.toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1] ?? null;
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
    id = url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/)?.[1] ?? null;
  }
  if (["youtube-nocookie.com", "www.youtube-nocookie.com"].includes(host)) {
    id = url.pathname.match(/^\/embed\/([\w-]{11})\/?$/)?.[1] ?? null;
  }
  if (!id || !/^[\w-]{11}$/.test(id)) throw invalidVideo();
  return id;
}

function invalidVideo() {
  return new BadRequestException("YouTube의 영상 주소나 공유 링크를 입력해 주세요");
}

function blockOf(value: unknown): StoryBlock {
  if (!value || typeof value !== "object") throw new BadRequestException("본문 내용을 확인해 주세요");
  const block = value as Record<string, unknown>;
  if (block.type === "image") {
    const assetId = optionalId(block.assetId);
    if (!assetId) throw new BadRequestException("본문 사진을 다시 선택해 주세요");
    return { type: "image", assetId, alt: showcaseText(block.alt ?? "", 200, "사진 설명") };
  }
  if (block.type === "paragraph" || block.type === "heading" || block.type === "quote") {
    return { type: block.type, text: showcaseText(block.text, 5000, "본문") };
  }
  throw new BadRequestException("지원하지 않는 본문 형식이에요");
}

export function imageIds(document: StoryDocument): Set<string> {
  const ids = new Set(document.coverAssetId ? [document.coverAssetId] : []);
  for (const block of document.blocks) if (block.type === "image") ids.add(block.assetId);
  return ids;
}

export function normalizeStory(value: unknown): StoryDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("공연 이야기 내용을 입력해 주세요");
  const row = value as Record<string, unknown>;
  if (!Array.isArray(row.blocks) || row.blocks.length > 100) throw new BadRequestException("본문은 문단과 사진을 합해 100개까지 등록할 수 있어요");
  const video = youtubeId(showcaseText(row.youtubeUrl ?? "", 2048, "YouTube 주소"));
  const doc: StoryDocument = {
    title: showcaseText(row.title, 120, "제목", true),
    summary: showcaseText(row.summary ?? "", 300, "짧은 소개"),
    coverAssetId: optionalId(row.coverAssetId),
    coverAlt: showcaseText(row.coverAlt ?? "", 200, "대표 이미지 설명"),
    blocks: row.blocks.map(blockOf),
    youtubeUrl: video ? 'https://www.youtube.com/watch?v=' + video : "",
    relatedProductionId: optionalId(row.relatedProductionId)
  };
  if (doc.blocks.reduce((n, b) => n + (b.type === "image" ? 0 : b.text.length), 0) > 60000) throw new BadRequestException("본문은 60,000자까지 작성할 수 있어요");
  if (imageIds(doc).size > 12) throw new BadRequestException("사진은 대표 이미지를 포함해 12장까지 올릴 수 있어요");
  return doc;
}
