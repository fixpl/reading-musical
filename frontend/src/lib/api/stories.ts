import { publicRequest } from "$lib/api/site";

export type StoryTextBlock = { type: "paragraph" | "heading" | "quote"; text: string };
export type StoryBlock = StoryTextBlock | { type: "image"; url: string; alt: string };

export type PublicStoryCard = {
  id: string;
  title: string;
  summary: string;
  coverUrl: string | null;
  coverAlt: string;
  publishedAt: string | null;
};

export type PublicStory = PublicStoryCard & {
  blocks: StoryBlock[];
  youtubeId: string | null;
  relatedProduction: { id: string; title: string } | null;
};

export const STORIES_PER_PAGE = 12;

export function storyPage(value: string | null): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && (page - 1) * STORIES_PER_PAGE <= 100000 ? page : 1;
}

export function storyListPath(page: number) {
  return page > 1 ? `/stories?page=${page}` : "/stories";
}

export function loadPublicStories(fetcher: typeof fetch, page: number) {
  const offset = (page - 1) * STORIES_PER_PAGE;
  return publicRequest<{ items: PublicStoryCard[]; total: number }>(
    `/public/stories?limit=${STORIES_PER_PAGE}&offset=${offset}`, fetcher
  );
}

export function loadPublicStory(fetcher: typeof fetch, id: string) {
  return publicRequest<PublicStory>(`/public/stories/${encodeURIComponent(id)}`, fetcher);
}

const dateFormat = new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeZone: "Asia/Seoul" });
export function storyDate(value: string) {
  return dateFormat.format(new Date(value));
}

export function youtubeVideoId(input: string): string | null {
  if (!input.trim()) return null;
  try {
    const url = new URL(input.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    let id: string | null = null;
    if (host === "youtu.be") {
      id = /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1] ?? null;
    } else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
      id = url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1] ?? null;
    } else if (host === "www.youtube-nocookie.com" || host === "youtube-nocookie.com") {
      id = /^\/embed\/([\w-]{11})\/?$/.exec(url.pathname)?.[1] ?? null;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
