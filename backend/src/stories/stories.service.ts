import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PerformanceStory, Prisma } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";
import { PrismaService } from "../prisma/prisma.service";
import { StoryListQueryDto } from "./dto";
import { imageIds, normalizeStory, StoryDocument, youtubeId } from "./story-document";
import { StoryImagesService } from "./story-images.service";

const visible = { deletedAt: null, publishedAt: { not: null } };
const publicFields = { id: true, publishedAt: true, published: true } as const;
type PublishedRow = Pick<PerformanceStory, "id" | "published" | "publishedAt">;
type StoryAction = "publish" | "unpublish" | "trash" | "restore";

@Injectable()
export class StoriesService {
  constructor(
    private readonly db: PrismaService,
    private readonly images: StoryImagesService,
    private readonly config: ConfigService
  ) {}

  private summary(row: PerformanceStory) {
    const draft = normalizeStory(row.draft);
    return { id: row.id, title: draft.title, summary: draft.summary, revision: row.revision,
      publishedAt: row.publishedAt, updatedAt: row.updatedAt, deletedAt: row.deletedAt,
      hasDraftChanges: row.publishedAt !== null && !isDeepStrictEqual(row.draft, row.published) };
  }

  private editor(row: PerformanceStory) {
    return { ...this.summary(row), draft: normalizeStory(row.draft) };
  }

  async adminList({ q, status, limit = 24, offset = 0 }: StoryListQueryDto) {
    const where: Prisma.PerformanceStoryWhereInput = { deletedAt: status === "trash" ? { not: null } : null };
    if (status === "published") where.publishedAt = { not: null };
    if (status === "draft") where.publishedAt = null;
    if (q?.trim()) where.title = { contains: q.trim(), mode: "insensitive" };
    const [rows, total] = await this.db.$transaction([
      this.db.performanceStory.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: limit, skip: offset }),
      this.db.performanceStory.count({ where })
    ]);
    return { items: rows.map(row => this.summary(row)), total };
  }

  private async find(id: string) {
    const row = await this.db.performanceStory.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("공연 이야기를 찾을 수 없어요");
    return row;
  }

  async adminDetail(id: string) { return this.editor(await this.find(id)); }

  private async readDraft(value: unknown) {
    const draft = normalizeStory(value);
    if (draft.relatedProductionId) {
      const production = await this.db.production.findFirst({ where: { id: draft.relatedProductionId, deletedAt: null }, select: { id: true } });
      if (!production) throw new BadRequestException("연결할 공연을 다시 선택해 주세요");
    }
    await this.images.validate(draft);
    return draft;
  }

  async create(value: unknown) {
    const draft = await this.readDraft(value);
    return this.editor(await this.db.performanceStory.create({ data: { title: draft.title, draft } }));
  }

  private async change(id: string, expectedRevision: number, data: Prisma.PerformanceStoryUpdateManyMutationInput, inTrash = false) {
    const [row] = await this.db.performanceStory.updateManyAndReturn({
      where: { id, revision: expectedRevision, deletedAt: inTrash ? { not: null } : null },
      data: { ...data, revision: { increment: 1 } }
    });
    if (!row) throw new ConflictException("다른 곳에서 내용이나 상태가 바뀌었어요. 새로고침 후 다시 확인해 주세요");
    return this.editor(row);
  }

  async save(id: string, expectedRevision: number, value: unknown) {
    const draft = await this.readDraft(value);
    return this.change(id, expectedRevision, { title: draft.title, draft });
  }

  async transition(id: string, expectedRevision: number, action: StoryAction) {
    if (action === "restore") return this.change(id, expectedRevision, { deletedAt: null }, true);
    if (action === "trash" || action === "unpublish") {
      return this.change(id, expectedRevision, { ...(action === "trash" ? { deletedAt: new Date() } : {}), publishedAt: null, published: Prisma.DbNull });
    }
    const row = await this.find(id);
    if (row.revision !== expectedRevision || row.deletedAt) throw new ConflictException("현재 초안을 새로고침한 뒤 공개해 주세요");
    const draft = normalizeStory(row.draft);
    if (!draft.blocks.some(b => b.type === "image" || b.text.trim()) && !draft.youtubeUrl && !draft.summary) {
      throw new BadRequestException("공개하려면 소개나 본문 또는 영상을 추가해 주세요");
    }
    await this.images.validate(draft, true);
    return this.change(id, expectedRevision, { published: draft, publishedAt: row.publishedAt ?? new Date() });
  }

  private imageUrl(storyId: string, assetId: string) {
    const base = (this.config.get<string>("API_EXTERNAL_URL") || "http://localhost:3000").replace(/\/+$/, "");
    const prefix = "/" + (this.config.get<string>("API_PREFIX") || "/api/v1").replace(/^\/+|\/+$/g, "");
    return (base.endsWith(prefix) ? base : base + prefix) + "/public/stories/" + storyId + "/images/" + assetId;
  }

  private publicSummary(row: PublishedRow, doc: StoryDocument) {
    return { id: row.id, title: doc.title, summary: doc.summary, publishedAt: row.publishedAt, coverAlt: doc.coverAlt,
      coverUrl: doc.coverAssetId ? this.imageUrl(row.id, doc.coverAssetId) : null };
  }

  async publicList(limit = 12, offset = 0) {
    const [rows, total] = await this.db.$transaction([
      this.db.performanceStory.findMany({ where: visible, select: publicFields, orderBy: [{ publishedAt: "desc" }, { id: "asc" }], skip: offset, take: limit }),
      this.db.performanceStory.count({ where: visible })
    ]);
    return { items: rows.map(row => this.publicSummary(row, normalizeStory(row.published))), total };
  }

  private async published(id: string) {
    const row = await this.db.performanceStory.findFirst({ where: { id, ...visible }, select: publicFields });
    if (!row) throw new NotFoundException("공개된 공연 이야기를 찾을 수 없어요");
    return { row, doc: normalizeStory(row.published) };
  }

  async publicDetail(id: string) {
    const { row, doc } = await this.published(id);
    const related = doc.relatedProductionId ? await this.db.productionShowcase.findFirst({
      where: { productionId: doc.relatedProductionId, publishedAt: { not: null }, production: { deletedAt: null, archived: false } },
      select: { productionId: true, published: true }
    }) : null;
    const publishedTitle = (related?.published as Record<string, unknown> | null)?.title;
    return {
      ...this.publicSummary(row, doc),
      blocks: doc.blocks.map(b => b.type === "image" ? { type: b.type, url: this.imageUrl(id, b.assetId), alt: b.alt } : b),
      relatedProduction: related && typeof publishedTitle === "string" ? { id: related.productionId, title: publishedTitle } : null,
      youtubeId: youtubeId(doc.youtubeUrl)
    };
  }

  async publicImage(id: string, assetId: string) {
    const { doc } = await this.published(id);
    if (!imageIds(doc).has(assetId)) throw new NotFoundException("공개된 사진을 찾을 수 없어요");
    return this.images.read(assetId);
  }

  async videoInfo(url: string) {
    const id = youtubeId(url);
    if (!id) throw new BadRequestException("YouTube 영상 주소를 입력해 주세요");
    const fallback = { id, title: null, thumbnailUrl: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" };
    const endpoint = new URL("https://www.youtube.com/oembed");
    endpoint.searchParams.set("url", "https://www.youtube.com/watch?v=" + id);
    endpoint.searchParams.set("format", "json");
    try {
      const response = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(3500) });
      if (!response.ok) return fallback;
      const meta = await response.json() as { title?: unknown };
      return { ...fallback, title: typeof meta?.title === "string" ? meta.title.slice(0, 300) : null };
    } catch { return fallback; }
  }
}
