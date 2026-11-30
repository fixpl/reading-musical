import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AssetsModule } from "../assets/assets.module";
import { AdminStoriesController, PublicStoriesController } from "./stories.controller";
import { StoriesService } from "./stories.service";
import { StoryImagesService } from "./story-images.service";

@Module({
  imports: [AssetsModule, JwtModule.register({})],
  controllers: [AdminStoriesController, PublicStoriesController],
  providers: [StoriesService, StoryImagesService]
})
export class StoriesModule {}
