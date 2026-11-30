import { AssetPurpose } from "../assets/dto";
import { AssetsService } from "../assets/assets.service";
import { normalizeStory, youtubeId } from "./story-document";
import { StoriesService } from "./stories.service";
import { StoryImagesService } from "./story-images.service";

const video = "Ab_-efGhI12";
const photoA = "17777777-7777-4777-8777-777777777111";
const photoB = "17777777-7777-4777-8777-777777777222";
const draft = normalizeStory({ title: "공연 기록", blocks: [{ type: "image", assetId: photoA, alt: "무대" }] });

describe("공연 이야기 외부 영상", () => {
  test.each([
    "https://www.youtube.com/watch?v=" + video + "&t=12s",
    "https://youtu.be/" + video + "?si=abc",
    "https://youtube.com/shorts/" + video,
    "https://www.youtube-nocookie.com/embed/" + video
  ])("대표 주소에서 영상 ID만 추출한다", url => expect(youtubeId(url)).toBe(video));

  test.each(["https://video.example/watch?v=" + video, "https://youtu.be/" + video + "/extra", "https://youtube.com/playlist?list=" + video])(
    "외부 호스트와 영상이 아닌 주소를 거부한다", url => expect(() => youtubeId(url)).toThrow()
  );

  test("YouTube 메타데이터가 없을 때에도 영상 ID와 썸네일을 반환한다", async () => {
    const spy = jest.spyOn(global, "fetch").mockRejectedValue(new Error("timeout"));
    try {
      const service = new StoriesService({} as never, {} as never, {} as never);
      const preview = await service.videoInfo("https://youtu.be/" + video);
      expect(preview).toMatchObject({ id: video, title: null, thumbnailUrl: expect.stringContaining(video) });
      expect(new URL(String(spy.mock.calls[0][0])).origin).toBe("https://www.youtube.com");
    } finally { spy.mockRestore(); }
  });
});

describe("공연 이야기 공개 경계", () => {
  function fixture() {
    const row = { id: "story", revision: 3, draft: { ...draft, coverAssetId: photoB }, published: draft,
      updatedAt: new Date(), publishedAt: new Date(), deletedAt: null };
    const db = { performanceStory: { findUnique: jest.fn().mockResolvedValue(row), findFirst: jest.fn().mockResolvedValue(row), updateManyAndReturn: jest.fn().mockResolvedValue([]) } };
    const images = { read: jest.fn(), validate: jest.fn() };
    const service = new StoriesService(db as never, images as never, { get: () => undefined } as never);
    return { db, row, images, service };
  }
  test("공개본에서 참조하는 사진만 이미지 경로에서 반환한다", async () => {
    const { db, images, service } = fixture();
    await expect(service.publicImage("story", photoB)).rejects.toMatchObject({ status: 404 });
    expect(images.read).not.toHaveBeenCalled();
    await service.publicImage("story", photoA);
    expect(images.read).toHaveBeenCalledWith(photoA);
    expect(db.performanceStory.findFirst.mock.calls[0][0].where).toMatchObject({ deletedAt: null, publishedAt: { not: null } });
  });
  test("공개된 상세에는 초안에서 바꾼 대표 이미지가 나오지 않는다", async () => {
    const { service } = fixture();
    const detail = await service.publicDetail("story");
    expect(detail.coverUrl).toBeNull();
    expect(detail.blocks[0]).toEqual({ type: "image", url: expect.stringContaining(photoA), alt: "무대" });
  });
  test("오래된 revision으로 재게시하거나 다른 탭에서 편집한 초안을 덮어쓸 수 없다", async () => {
    const { db, service } = fixture();
    await expect(service.transition("story", 1, "publish")).rejects.toMatchObject({ status: 409 });
    expect(db.performanceStory.updateManyAndReturn).not.toHaveBeenCalled();
    await expect(service.save("story", 3, draft)).rejects.toMatchObject({ status: 409 });
    expect(db.performanceStory.updateManyAndReturn.mock.calls[0][0].where).toEqual({ id: "story", revision: 3, deletedAt: null });
  });
  test("사용자 프로필 사진을 글 이미지로 재사용할 수 없다", async () => {
    const files = { isStoryImageStorageKey: () => false, readExactObject: jest.fn() };
    const image = new StoryImagesService({ asset: { findMany: async () => [{ storageKey: "profile/u/photo.png" }] } } as never, files as never);
    await expect(image.validate(draft, true)).rejects.toMatchObject({ status: 400 });
    expect(files.readExactObject).not.toHaveBeenCalled();
  });
  test("일반 회원에게는 공연 이야기 사진 업로드 권한을 발급하지 않는다", async () => {
    const service = new AssetsService({} as never, { get: () => undefined } as never);
    await expect(service.createAsset({ purpose: AssetPurpose.STORY_IMAGE, size: 8, fileName: "photo.png", mimeType: "image/png" },
      { platformRole: "USER" } as never)).rejects.toMatchObject({ status: 403 });
  });
});
