import { BadRequestException, Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AssetsService } from "../assets/assets.service";
import { PrismaService } from "../prisma/prisma.service";
import { imageIds, StoryDocument } from "./story-document";
import { matchesRasterImage } from "../assets/raster-image";

@Injectable()
export class StoryImagesService {
  constructor(private readonly db: PrismaService, private readonly assets: AssetsService) {}

  async validate(document: StoryDocument, readContents = false) {
    const ids = [...imageIds(document)];
    if (!ids.length) return;
    const rows = await this.db.asset.findMany({ where: { id: { in: ids }, productionId: null, kind: "IMAGE" } });
    if (rows.length !== ids.length || !rows.every(row => this.assets.isStoryImageStorageKey(row.storageKey))) {
      throw new BadRequestException("공연 이야기에 올린 이미지만 사용할 수 있어요");
    }
    for (const row of rows) {
      if (readContents) await this.read(row.id);
      else await this.assets.assertStoredObject(row);
    }
  }

  async read(assetId: string) {
    const asset = await this.db.asset.findUnique({ where: { id: assetId } });
    if (!asset || !this.assets.isStoryImageStorageKey(asset.storageKey) || asset.sizeBytes <= 0 || asset.sizeBytes > 10 * 1024 * 1024) {
      throw new BadRequestException("공연 이야기 사진을 찾을 수 없어요");
    }
    const body = await this.assets.readExactObject(asset);
    const digest = createHash("sha256").update(body).digest("hex");
    if (asset.sizeBytes !== body.length || asset.checksum !== "sha256:" + digest || !matchesRasterImage(body, asset.mime)) {
      throw new BadRequestException("이미지 파일을 확인할 수 없어요. 사진을 다시 올려 주세요");
    }
    return { body, mime: asset.mime };
  }
}
