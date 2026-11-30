import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PlatformRoles } from "../common/decorators/platform-roles.decorator";
import { ProductionRoles } from "../common/decorators/production-roles.decorator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import {
  AddMembersDto,
  CheckProductionTitleQueryDto,
  CreateInvitationDto,
  CreateProductionDto,
  DuplicateProductionDto,
  PositionRequirementDto,
  PutStaffAssignmentsDto,
  ReplacePositionRequirementsDto,
  RestoreProductionDto,
  SearchProductionQueryDto,
  SetBackgroundVideoDto,
  UpdateMemberDto,
  UpdatePositionRequirementDto,
  UpdateProductionDto
} from "./dto";
import { ProductionsService } from "./productions.service";
import { AllowDeletedProduction } from "../common/decorators/allow-deleted-production.decorator";
import { ActiveInvitationProductionGuard, NoRunningReadingGuard } from "./production-availability.guard";

@ApiTags("productions")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller("productions")
export class ProductionsController {
  constructor(private readonly productionsService: ProductionsService) {}

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.productionsService.listForUser(user);
  }

  @Get("check-title")
  checkTitle(@Query() query: CheckProductionTitleQueryDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.checkTitle(query, user);
  }

  @Post()
  create(@Body() dto: CreateProductionDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.create(dto, user);
  }

  @Get("deleted")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  listDeleted(@CurrentUser() user: RequestUser) {
    return this.productionsService.listDeleted(user);
  }

  @Get(":id")
  findOne(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.findOne(id, user);
  }

  @Get(":id/access")
  @Header("Cache-Control", "private, no-store")
  getCapabilities(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.getCapabilities(id, user);
  }

  @Get(":id/readiness")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER", "DIRECTOR", "STAGE_MANAGER")
  getReadiness(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.getReadiness(id, user);
  }

  @Get(":id/search")
  search(@Param("id") id: string, @Query() query: SearchProductionQueryDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.search(id, query, user);
  }

  @Get(":id/people")
  listPeople(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.listPeople(id, user);
  }

  @Get(":id/positions")
  listPositions(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.listPositionRequirements(id, user);
  }

  @Post(":id/positions")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  createPosition(@Param("id") id: string, @Body() dto: PositionRequirementDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.createPositionRequirement(id, dto, user);
  }

  @Put(":id/positions")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  replacePositions(@Param("id") id: string, @Body() dto: ReplacePositionRequirementsDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.replacePositionRequirements(id, dto, user);
  }

  @Patch(":id/positions/:positionId")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  updatePosition(
    @Param("id") id: string,
    @Param("positionId") positionId: string,
    @Body() dto: UpdatePositionRequirementDto,
    @CurrentUser() user: RequestUser
  ) {
    return this.productionsService.updatePositionRequirement(id, positionId, dto, user);
  }

  @Delete(":id/positions/:positionId")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  deletePosition(@Param("id") id: string, @Param("positionId") positionId: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.deletePositionRequirement(id, positionId, user);
  }

  @Patch(":id/background-video")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER", "DIRECTOR", "STAGE_MANAGER")
  setBackgroundVideo(@Param("id") id: string, @Body() dto: SetBackgroundVideoDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.setBackgroundVideo(id, dto, user);
  }

  @Patch(":id")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  update(@Param("id") id: string, @Body() dto: UpdateProductionDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.update(id, dto, user);
  }

  @Post(":id/archive")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  archive(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.archive(id, user);
  }

  @Delete(":id")
  @UseGuards(NoRunningReadingGuard)
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  softDelete(@Param("id") id: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.softDelete(id, user);
  }

  @Post(":id/restore")
  @AllowDeletedProduction()
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  restore(@Param("id") id: string, @CurrentUser() user: RequestUser, @Body() dto?: RestoreProductionDto) {
    return this.productionsService.restore(id, user, dto);
  }

  @Post(":id/duplicate")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  duplicate(@Param("id") id: string, @Body() dto: DuplicateProductionDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.duplicate(id, dto, user);
  }

  @Get(":id/members")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER", "DIRECTOR", "STAGE_MANAGER")
  listMembers(@Param("id") id: string) {
    return this.productionsService.listMembers(id);
  }

  @Post(":id/members")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  addMembers(@Param("id") id: string, @Body() dto: AddMembersDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.addMembers(id, dto, user);
  }

  @Patch(":id/members/:membershipId")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  updateMember(
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
    @Body() dto: UpdateMemberDto,
    @CurrentUser() user: RequestUser
  ) {
    return this.productionsService.updateMember(id, membershipId, dto, user);
  }

  @Delete(":id/members/:membershipId")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  removeMember(@Param("id") id: string, @Param("membershipId") membershipId: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.removeMember(id, membershipId, user);
  }

  @Get(":id/invitations")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  listInvitations(@Param("id") id: string) {
    return this.productionsService.listInvitations(id);
  }

  @Delete(":id/invitations/:invitationId")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  revokeInvitation(@Param("id") id: string, @Param("invitationId") invitationId: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.revokeInvitation(id, invitationId, user);
  }

  @Post(":id/invitations")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER")
  createInvitation(@Param("id") id: string, @Body() dto: CreateInvitationDto, @CurrentUser() user: RequestUser) {
    return this.productionsService.createInvitation(id, dto, user);
  }

  @Get(":id/members/:membershipId/staff-assignments")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER", "STAGE_MANAGER")
  getStaffAssignments(@Param("id") id: string, @Param("membershipId") membershipId: string) {
    return this.productionsService.getStaffAssignments(id, membershipId);
  }

  @Put(":id/members/:membershipId/staff-assignments")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER", "STAGE_MANAGER")
  putStaffAssignments(
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
    @Body() dto: PutStaffAssignmentsDto,
    @CurrentUser() user: RequestUser
  ) {
    return this.productionsService.putStaffAssignments(id, membershipId, dto, user);
  }

  @Post(":id/members/:membershipId/staff-assignments")
  @PlatformRoles("SUPER_ADMIN", "ORG_ADMIN")
  @ProductionRoles("PRODUCER", "STAGE_MANAGER")
  postStaffAssignments(
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
    @Body() dto: PutStaffAssignmentsDto,
    @CurrentUser() user: RequestUser
  ) {
    return this.productionsService.putStaffAssignments(id, membershipId, dto, user);
  }
}

@ApiTags("invitations")
@Controller("invitations")
@UseGuards(ActiveInvitationProductionGuard)
export class InvitationsController {
  constructor(private readonly productionsService: ProductionsService) {}

  @Get(":token")
  getInvitation(@Param("token") token: string) {
    return this.productionsService.getInvitation(token);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post(":token/accept")
  acceptInvitation(@Param("token") token: string, @CurrentUser() user: RequestUser) {
    return this.productionsService.acceptInvitation(token, user);
  }
}
