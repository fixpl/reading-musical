import { error, redirect } from "@sveltejs/kit";
import { loadPublicStories, STORIES_PER_PAGE, storyListPath, storyPage } from "$lib/api/stories";
import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ fetch, depends, setHeaders, url }) => {
  depends("stories:public");
  setHeaders({ "cache-control": "no-store" });
  const currentPage = storyPage(url.searchParams.get("page"));
  const result = await loadPublicStories(fetch, currentPage).catch(() =>
    error(503, "공연 이야기를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.")
  );
  const pageCount = Math.max(1, Math.ceil(result.total / STORIES_PER_PAGE));
  if (currentPage > pageCount) redirect(307, storyListPath(pageCount));
  return { items: result.items, currentPage, pageCount };
};
