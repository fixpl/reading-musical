import { error } from "@sveltejs/kit";
import { PublicApiError } from "$lib/api/site";
import { loadPublicStory, storyPage } from "$lib/api/stories";
import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ params, fetch, setHeaders, depends, url }) => {
  setHeaders({ "cache-control": "no-store" });
  depends("stories:public");
  try {
    return { story: await loadPublicStory(fetch, params.id), fromPage: storyPage(url.searchParams.get("page")) };
  } catch (failure) {
    if (failure instanceof PublicApiError && (failure.status === 400 || failure.status === 404)) {
      error(404, "주소를 확인해 주세요. 글이 비공개로 바뀌었을 수 있어요.");
    }
    error(503, "공연 이야기를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.");
  }
};
