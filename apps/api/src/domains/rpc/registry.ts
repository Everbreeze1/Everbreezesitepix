import { z } from "zod";
import {
  JOB_TITLE_MAX,
  POSITION_NAME_MAX,
  POSITION_PERMISSIONS,
} from "@everlumen/shared/team-permissions";
import {
  COMPANY_GOAL_IDS,
  HEARD_FROM_IDS,
  INDUSTRY_IDS,
  PROJECT_VOLUME_IDS,
  TEAM_SIZE_IDS,
} from "@everlumen/shared";
import { clientIp } from "../../lib/rate-limit";
import { AuthError, type ServiceContext } from "../../lib/user-context";
import { geocodeAddressInputSchema, geocodeAddressService } from "../maps/geocode";
import { synthesizeBreezeSpeechService, synthesizeSpeechInputSchema } from "../tts/synthesize";
import {
  editTemplateWithAiInputSchema,
  editTemplateWithAiService,
  getTemplateAiStatusService,
} from "../ai/template-edit";
import {
  cancelSigningService,
  declineSigningInputSchema,
  declineSigningService,
  getPageSigningInputSchema,
  getPageSigningService,
  getSignedPdfService,
  getSigningInputSchema,
  getSigningPdfService,
  getSigningService,
  remindSignerInputSchema,
  remindSignerService,
  sendForSignatureInputSchema,
  sendForSignatureService,
  signDocumentInputSchema,
  signDocumentService,
  signingIdInputSchema,
} from "../projects/signing";
import { createPdfPageInputSchema, createPdfPageService } from "../projects/pdf-pages";
import { draftTasksFromNoteInputSchema, draftTasksFromNoteService } from "../ai/draft-tasks";
import { editChecklistWithAiInputSchema, editChecklistWithAiService } from "../ai/checklist-edit";
import { transcribeVoiceNoteInputSchema, transcribeVoiceNoteService } from "../ai/voice-note";
import {
  createPhotoCommentInputSchema,
  createPhotoCommentService,
  deletePhotoCommentInputSchema,
  deletePhotoCommentService,
  getPhotoCommentInputSchema,
  getPhotoCommentService,
  listPhotoCommentsInputSchema,
  listPhotoCommentsService,
} from "../photos/comments";
import {
  createPhotoShareInputSchema,
  createPhotoShareService,
  getPublicPhotoShareService,
  listPhotoSharesInputSchema,
  listPhotoSharesService,
  publicPhotoShareInputSchema,
  revokePhotoShareInputSchema,
  revokePhotoShareService,
} from "../photos/shares";
import {
  getTrashCountsService,
  listTrashedPhotosInputSchema,
  listTrashedPhotosService,
  listTrashedProjectsService,
  purgePhotosInputSchema,
  purgePhotosService,
  purgeProjectInputSchema,
  purgeProjectService,
  restorePhotosInputSchema,
  restorePhotosService,
  restoreProjectInputSchema,
  restoreProjectService,
  softDeleteProjectInputSchema,
  softDeleteProjectService,
} from "../trash/service";
import { combineProjectsInputSchema, combineProjectsService } from "../projects/actions";
import {
  ensureProjectShareInputSchema,
  ensureProjectShareService,
  getProjectShareInputSchema,
  getProjectShareService,
  getPublicProjectShareService,
  publicProjectShareInputSchema,
  setProjectShareInputSchema,
  setProjectShareService,
} from "../projects/public-share";
import {
  getPublicProjectReportService,
  publicProjectReportInputSchema,
} from "../reports/public-get";
import { generateSiteLogPdfInputSchema, generateSiteLogPdfService } from "../reports/site-log-pdf";
import { deleteMyAccountInputSchema, deleteMyAccountService } from "../account/delete-account";
import {
  analyzePhotoService,
  chatWithAssistantService,
  describeSiteLogPhotosService,
  extractPhotoTextService,
  summarizePhotosReportService,
  summarizeWalkthroughsReportService,
} from "../ai/service";
import {
  acceptInviteService,
  acceptInviteSignupService,
  createTeamService,
  dismissSetupPromptService,
  getMyTeamService,
  getProjectContributorsService,
  getTeamActivityService,
  inviteMemberService,
  leaveTeamService,
  lookupInviteService,
  removeMemberService,
  resendInviteService,
  resendMemberConfirmationService,
  resendInviteConfirmationService,
  revokeInviteService,
  saveCompanyProfileService,
  deletePositionService,
  savePositionService,
  updateMemberRoleService,
  updateMemberJobTitleService,
  setMemberProjectsService,
  getMemberProjectsService,
  getProjectAssigneesService,
  setProjectAssigneesService,
} from "../teams/service";
import {
  acceptSubcontractorInviteService,
  acceptSubcontractorInviteSignupService,
  inviteSubcontractorService,
  listSubcontractorsService,
  lookupSubcontractorInviteService,
  revokeSubcontractorService,
  setSubcontractorProjectsService,
} from "../subcontractors/service";
import {
  createBillingPortalSessionInputSchema,
  createBillingPortalSessionService,
  createCheckoutSessionInputSchema,
  createCheckoutSessionService,
} from "../billing/service";
import {
  applyProjectBlueprintInputSchema,
  applyProjectBlueprintService,
  getProjectBlueprintOriginInputSchema,
  getProjectBlueprintOriginService,
  listBlueprintItemSourcesInputSchema,
  listBlueprintItemSourcesService,
} from "../blueprints/service";
import {
  addProjectToGroupService,
  createProjectGroupService,
  deleteProjectGroupService,
  getProjectGroupService,
  listProjectGroupsService,
  setGroupProjectsService,
  updateProjectGroupService,
} from "../projects/groups";
import {
  createReportFromWalkInputSchema,
  createReportFromWalkthroughService,
  createWalkthroughSessionService,
  ensureWalkthroughPhotoLinksService,
  finishWalkthroughSessionService,
  generateWalkthroughReportService,
  generateWalkthroughSummaryInputSchema,
  generateWalkthroughNarrationService,
  generateWalkthroughSummaryService,
  getPublicWalkthroughService,
  listProjectWalkthroughsService,
  regenerateWalkthroughSummaryInputSchema,
  regenerateWalkthroughSummaryService,
  saveWalkthroughPhotoService,
  setWalkthroughShareService,
  setWalkthroughStatusService,
  transcribeWalkthroughInputSchema,
  transcribeWalkthroughService,
  getWalkthroughTranscriptionService,
  updateWalkthroughVideoPathService,
  walkthroughNarrationInputSchema,
  walkthroughTranscriptionInputSchema,
} from "../walkthroughs/service";
import {
  getUnreadNotificationCountService,
  listNotificationsInputSchema,
  listNotificationsService,
  markAllNotificationsReadService,
  markNotificationReadInputSchema,
  markNotificationReadService,
} from "../notifications/service";
import {
  addTaskWatchersInputSchema,
  addTaskWatchersService,
  createTaskCommentInputSchema,
  createTaskCommentService,
  deleteTaskCommentInputSchema,
  deleteTaskCommentService,
  dispatchTaskNotificationsInputSchema,
  dispatchTaskNotificationsService,
  listTaskCollaborationInputSchema,
  listTaskCollaborationService,
  removeTaskWatcherInputSchema,
  removeTaskWatcherService,
} from "../tasks/service";
import { checkIsPlatformAdminService, getAdminMetricsService } from "../admin/service";
import {
  listPlatformUsersInputSchema,
  listPlatformUsersService,
  setPlatformAdminInputSchema,
  setPlatformAdminService,
} from "../admin/users";
import {
  listAllNotificationsInputSchema,
  listAllNotificationsService,
  sendAdminNotificationInputSchema,
  sendAdminNotificationService,
} from "../admin/notifications";
import {
  getPlatformTeamDetailInputSchema,
  getPlatformTeamDetailService,
  listPlatformTeamsInputSchema,
  listPlatformTeamsService,
  syncTeamBillingInputSchema,
  syncTeamBillingService,
} from "../admin/teams";
import { listAdminAuditLogInputSchema, listAdminAuditLogService } from "../admin/audit";
import {
  deletePlatformUserInputSchema,
  deletePlatformUserService,
  getPlatformUserDetailInputSchema,
  getPlatformUserDetailService,
  runUserSupportActionService,
  userSupportActionInputSchema,
} from "../admin/user-detail";
import {
  getBillingReconciliationService,
  getTeamBillingInputSchema,
  getTeamBillingService,
  manageTeamSubscriptionInputSchema,
  manageTeamSubscriptionService,
  overrideTeamPlanInputSchema,
  overrideTeamPlanService,
} from "../admin/billing";
import {
  listShareLinksInputSchema,
  listShareLinksService,
  revokeShareLinksInputSchema,
  revokeShareLinksService,
} from "../admin/shares";
import { getApiHealthInputSchema, getApiHealthService, listJobRunsService } from "../admin/health";
import {
  exportTeamsInputSchema,
  exportTeamsService,
  getTeamIndustryMixService,
  listTeamDirectoryInputSchema,
  listTeamDirectoryService,
} from "../admin/team-directory";
import {
  addUserNoteInputSchema,
  addUserNoteService,
  bulkUserActionInputSchema,
  exportUsersInputSchema,
  exportUsersService,
  listUserDirectoryInputSchema,
  listUserDirectoryService,
  listUserNotesInputSchema,
  listUserNotesService,
  runBulkUserActionService,
  setAdminRoleInputSchema,
  setAdminRoleService,
  setUserTeamRoleInputSchema,
  setUserTeamRoleService,
} from "../admin/user-directory";
import { createPlatformUserInputSchema, createPlatformUserService } from "../admin/create-user";
import {
  getContentLibraryService,
  getPlatformUsageInputSchema,
  getPlatformUsageService,
} from "../admin/usage";
import {
  getFeedbackSummaryService,
  listFeedbackInputSchema,
  listFeedbackService,
  replyToFeedbackInputSchema,
  replyToFeedbackService,
  setFeedbackStatusInputSchema,
  setFeedbackStatusService,
} from "../admin/feedback";
import {
  listReviewLinksService,
  setReviewLinksInputSchema,
  setReviewLinksService,
} from "../teams/review-links";
import {
  createProjectBoardInputSchema,
  createProjectBoardService,
  deleteProjectBoardInputSchema,
  deleteProjectBoardService,
  listProjectBoardsService,
  setProjectPipelineStageInputSchema,
  setProjectPipelineStageService,
  updateProjectBoardInputSchema,
  updateProjectBoardService,
} from "../projects/boards";
import {
  createDocumentFolderInputSchema,
  createDocumentFolderService,
  createProjectPageInputSchema,
  createProjectPageService,
  deleteDocumentFolderInputSchema,
  deleteDocumentFolderService,
  deleteProjectPageInputSchema,
  deleteProjectPageService,
  duplicateProjectPageInputSchema,
  duplicateProjectPageService,
  getProjectPageInputSchema,
  getProjectPageService,
  getPublicProjectPageService,
  listProjectDocumentTreeInputSchema,
  listProjectDocumentTreeService,
  listReportPagesInputSchema,
  listReportPagesService,
  moveDocumentFolderInputSchema,
  moveDocumentFolderService,
  moveDocumentInputSchema,
  moveDocumentService,
  publicProjectPageInputSchema,
  renameDocumentFolderInputSchema,
  renameDocumentFolderService,
  setProjectPageShareInputSchema,
  setProjectPageShareService,
  updateProjectPageInputSchema,
  updateProjectPageService,
} from "../projects/pages";
import {
  getPublicChecklistService,
  getPublicWorkflowService,
  publicFieldRecordInputSchema,
} from "../projects/field-records";
import {
  generatePagePdfInputSchema,
  generatePagePdfService,
  getPublicProjectPagePdfService,
  publicPagePdfInputSchema,
} from "../projects/page-pdf";
import {
  generateProjectPageInputSchema,
  generateProjectPageService,
} from "../projects/page-generate";
import {
  deleteSummaryInputSchema,
  deleteWalkthroughSummaryService,
  generateSummaryForWalkthroughInputSchema,
  generateSummaryForWalkthroughService,
  generateSummaryFromPhotosInputSchema,
  generateSummaryFromPhotosService,
  getPublicSummaryService,
  getSummaryInputSchema,
  getWalkthroughSummaryService,
  listProjectSummariesInputSchema,
  listProjectSummariesService,
  publicSummaryInputSchema,
  setSummaryShareInputSchema,
  setSummaryShareService,
  updateSummaryInputSchema,
  updateWalkthroughSummaryService,
} from "../walkthroughs/summaries";
import { fullReportInputSchema, generateFullReportService } from "../projects/full-report";
import {
  comprehensiveReportInputSchema,
  generateComprehensiveReportService,
} from "../projects/comprehensive-report";
import {
  autoDailyLogInputSchema,
  autoDailyLogService,
  listProjectDailyLogsInputSchema,
  listProjectDailyLogsService,
} from "../projects/daily-log";
import {
  createPageFromTemplateInputSchema,
  createPageFromTemplateService,
  getDocumentTemplateInputSchema,
  getDocumentTemplateService,
  listDocumentTemplatesService,
  previewDocumentTemplateInputSchema,
  previewDocumentTemplateService,
  savePageAsTemplateInputSchema,
  savePageAsTemplateService,
  updateTemplateFromPageInputSchema,
  updateTemplateFromPageService,
} from "../projects/page-templates";
import {
  createTextSnippetInputSchema,
  createTextSnippetService,
  deleteTextSnippetInputSchema,
  deleteTextSnippetService,
  listTextSnippetsService,
  updateTextSnippetInputSchema,
  updateTextSnippetService,
} from "../projects/text-snippets";
import {
  createShowcaseFromProjectInputSchema,
  createShowcaseFromProjectService,
  createShowcaseInputSchema,
  createShowcaseService,
  deleteShowcaseInputSchema,
  deleteShowcaseService,
  getPublicShowcaseService,
  getShowcaseInputSchema,
  getShowcaseService,
  listShowcasesService,
  publicShowcaseInputSchema,
  setShowcaseItemsInputSchema,
  setShowcaseItemsService,
  setShowcaseSectionsInputSchema,
  setShowcaseSectionsService,
  setShowcaseShareInputSchema,
  setShowcaseShareService,
  updateShowcaseInputSchema,
  updateShowcaseService,
} from "../showcases/service";
import { listTimelineActivityInputSchema, listTimelineActivityService } from "../timeline/service";
import {
  checkPortfolioSlugInputSchema,
  checkPortfolioSlugService,
  getMyPortfolioService,
  reorderPortfolioShowcasesInputSchema,
  reorderPortfolioShowcasesService,
  rotatePortfolioEmbedKeyService,
  updatePortfolioInputSchema,
  updatePortfolioService,
  updateShowcaseSiteInputSchema,
  updateShowcaseSiteService,
} from "../portfolio/service";
import {
  connectGoogleBusinessInputSchema,
  connectGoogleBusinessService,
  disconnectGoogleBusinessService,
  lookupGoogleBusinessInputSchema,
  lookupGoogleBusinessService,
  refreshGoogleBusinessService,
} from "../portfolio/google-business";
import {
  getPortfolioEmbedService,
  getPublicPortfolioService,
  getPublicPortfolioShowcaseService,
  listPublicPortfolioUrlsService,
  portfolioEmbedInputSchema,
  publicPortfolioInputSchema,
  publicPortfolioShowcaseInputSchema,
} from "../portfolio/public";

export type RpcEntry = {
  public?: boolean;
  /** Expensive / side-effecting ops - clients SHOULD send Idempotency-Key. */
  idempotent?: boolean;
  handle: (ctx: ServiceContext | null, data: unknown, request?: Request) => Promise<unknown>;
};

function authed(
  parse: (data: unknown) => unknown,
  service: (ctx: ServiceContext, data: never) => Promise<unknown>,
  opts?: { idempotent?: boolean },
): RpcEntry {
  return {
    idempotent: opts?.idempotent,
    handle: async (ctx, data) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return service(ctx, parse(data) as never);
    },
  };
}

function pub(
  parse: (data: unknown) => unknown,
  service: (data: never) => Promise<unknown>,
): RpcEntry {
  return {
    public: true,
    handle: async (_ctx, data) => service(parse(data) as never),
  };
}

/** A public op that records where the request came from, as a signature does. */
function pubFrom(
  parse: (data: unknown) => unknown,
  service: (data: never, from: { ip: string | null; userAgent: string | null }) => Promise<unknown>,
): RpcEntry {
  return {
    public: true,
    handle: async (_ctx, data, request) =>
      service(parse(data) as never, {
        ip: request ? clientIp(request) : null,
        userAgent: request?.headers.get("user-agent")?.slice(0, 400) ?? null,
      }),
  };
}

export const rpcRegistry: Record<string, RpcEntry> = {
  // Send for signature; see domains/projects/signing.ts.
  getPageSigning: authed(
    (d) => getPageSigningInputSchema.parse(d),
    getPageSigningService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  sendForSignature: authed(
    (d) => sendForSignatureInputSchema.parse(d),
    sendForSignatureService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  remindSigner: authed(
    (d) => remindSignerInputSchema.parse(d),
    remindSignerService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  cancelSigning: authed(
    (d) => signingIdInputSchema.parse(d),
    cancelSigningService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getSignedPdf: authed(
    (d) => signingIdInputSchema.parse(d),
    getSignedPdfService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getSigning: pubFrom((d) => getSigningInputSchema.parse(d), getSigningService as never),
  signDocument: pubFrom((d) => signDocumentInputSchema.parse(d), signDocumentService as never),
  declineSigning: pubFrom(
    (d) => declineSigningInputSchema.parse(d),
    declineSigningService as never,
  ),
  getSigningPdf: pub(
    (d) => getSigningInputSchema.parse(d),
    getSigningPdfService as (data: never) => Promise<unknown>,
  ),
  geocodeAddress: authed(
    (d) => geocodeAddressInputSchema.parse(d),
    geocodeAddressService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  synthesizeBreezeSpeech: authed(
    (d) => synthesizeSpeechInputSchema.parse(d),
    synthesizeBreezeSpeechService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listPhotoComments: authed(
    (d) => listPhotoCommentsInputSchema.parse(d),
    listPhotoCommentsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPhotoComment: authed(
    (d) => getPhotoCommentInputSchema.parse(d),
    getPhotoCommentService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createPhotoComment: authed(
    (d) => createPhotoCommentInputSchema.parse(d),
    createPhotoCommentService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deletePhotoComment: authed(
    (d) => deletePhotoCommentInputSchema.parse(d),
    deletePhotoCommentService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createPhotoShare: authed(
    (d) => createPhotoShareInputSchema.parse(d),
    createPhotoShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listPhotoShares: authed(
    (d) => listPhotoSharesInputSchema.parse(d),
    listPhotoSharesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  revokePhotoShare: authed(
    (d) => revokePhotoShareInputSchema.parse(d),
    revokePhotoShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicPhotoShare: pub(
    (d) => publicPhotoShareInputSchema.parse(d),
    getPublicPhotoShareService as (data: never) => Promise<unknown>,
  ),
  listTrashedPhotos: authed(
    (d) => listTrashedPhotosInputSchema.parse(d),
    listTrashedPhotosService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  restorePhotos: authed(
    (d) => restorePhotosInputSchema.parse(d),
    restorePhotosService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  purgePhotos: authed(
    (d) => purgePhotosInputSchema.parse(d),
    purgePhotosService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listTrashedProjects: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listTrashedProjectsService(ctx);
    },
  },
  softDeleteProject: authed(
    (d) => softDeleteProjectInputSchema.parse(d),
    softDeleteProjectService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  restoreProject: authed(
    (d) => restoreProjectInputSchema.parse(d),
    restoreProjectService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  purgeProject: authed(
    (d) => purgeProjectInputSchema.parse(d),
    purgeProjectService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getTrashCounts: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getTrashCountsService(ctx);
    },
  },
  combineProjects: authed(
    (d) => combineProjectsInputSchema.parse(d),
    combineProjectsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicProjectReport: pub(
    (d) => publicProjectReportInputSchema.parse(d),
    getPublicProjectReportService as (data: never) => Promise<unknown>,
  ),
  generateSiteLogPdf: authed(
    (d) => generateSiteLogPdfInputSchema.parse(d),
    generateSiteLogPdfService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  analyzePhoto: authed(
    (d) => z.object({ photoId: z.string().uuid() }).parse(d),
    analyzePhotoService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  chatWithAssistant: authed(
    (d) =>
      z
        .object({
          conversationId: z.string().uuid().optional(),
          message: z.string().min(1).max(4000),
          photoId: z.string().uuid().optional(),
          title: z.string().max(120).optional(),
        })
        .parse(d),
    chatWithAssistantService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  summarizePhotosReport: authed(
    (d) =>
      z
        .object({
          photoIds: z.array(z.string().uuid()).min(1).max(40),
          title: z.string().max(120).optional(),
        })
        .parse(d),
    summarizePhotosReportService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  describeSiteLogPhotos: authed(
    (d) => z.object({ photoIds: z.array(z.string().uuid()).min(1).max(40) }).parse(d),
    describeSiteLogPhotosService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  summarizeWalkthroughsReport: authed(
    (d) =>
      z
        .object({
          walkthroughIds: z.array(z.string().uuid()).min(1).max(20),
          title: z.string().max(120).optional(),
        })
        .parse(d),
    summarizeWalkthroughsReportService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  extractPhotoText: authed(
    (d) => z.object({ photoId: z.string().uuid() }).parse(d),
    extractPhotoTextService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  getMyTeam: {
    handle: async (ctx) => {
      if (!ctx) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      return getMyTeamService(ctx);
    },
  },
  createTeam: authed(
    (d) => z.object({ name: z.string().trim().min(1).max(80) }).parse(d),
    createTeamService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  /*
   * The setup wizard saves per step, so every field is optional and only what
   * is sent gets written. `.nullable()` is meaningful and separate from
   * optional: null clears an answer, absent leaves it alone.
   *
   * The enums come from packages/shared, the same list the wizard renders, so
   * the server cannot drift into accepting an industry the UI stopped offering
   * or rejecting one it started to.
   */
  saveCompanyProfile: authed(
    (d) =>
      z
        .object({
          companyName: z.string().trim().min(1).max(80).optional(),
          industry: z
            .enum(INDUSTRY_IDS as [string, ...string[]])
            .nullable()
            .optional(),
          trades: z
            .array(z.enum(INDUSTRY_IDS as [string, ...string[]]))
            .max(INDUSTRY_IDS.length)
            .optional(),
          team_size: z
            .enum(TEAM_SIZE_IDS as [string, ...string[]])
            .nullable()
            .optional(),
          project_volume: z
            .enum(PROJECT_VOLUME_IDS as [string, ...string[]])
            .nullable()
            .optional(),
          goals: z
            .array(z.enum(COMPANY_GOAL_IDS as [string, ...string[]]))
            .max(COMPANY_GOAL_IDS.length)
            .optional(),
          heard_from: z
            .enum(HEARD_FROM_IDS as [string, ...string[]])
            .nullable()
            .optional(),
          service_area: z.string().trim().max(120).nullable().optional(),
        })
        .parse(d),
    saveCompanyProfileService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  dismissSetupPrompt: {
    handle: async (ctx) => {
      if (!ctx) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      return dismissSetupPromptService(ctx);
    },
  },
  createCheckoutSession: authed(
    (d) => createCheckoutSessionInputSchema.parse(d),
    createCheckoutSessionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  createBillingPortalSession: authed(
    (d) => createBillingPortalSessionInputSchema.parse(d),
    createBillingPortalSessionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  applyProjectBlueprint: authed(
    (d) => applyProjectBlueprintInputSchema.parse(d),
    applyProjectBlueprintService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // A pure read - deliberately not `{ idempotent: true }`, which is the
  // write-dedup path.
  getProjectBlueprintOrigin: authed(
    (d) => getProjectBlueprintOriginInputSchema.parse(d),
    getProjectBlueprintOriginService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listBlueprintItemSources: authed(
    (d) => listBlueprintItemSourcesInputSchema.parse(d),
    listBlueprintItemSourcesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  inviteMember: authed(
    (d) =>
      z
        .object({
          email: z.string().trim().toLowerCase().email().max(200),
          // Same list the invite form offers (`assignableRoles`). This used to
          // be ["admin", "member"], so choosing Manager, Standard or Restricted
          // failed validation and only Admin invites went through. `member`
          // stays accepted as the historical spelling of Standard.
          role: z
            .enum(["admin", "manager", "standard", "restricted", "member"])
            .default("standard"),
          // A position the company made up. It wins over `role`.
          positionId: z.string().uuid().nullish(),
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    inviteMemberService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  revokeInvite: authed(
    (d) => z.object({ inviteId: z.string().uuid() }).parse(d),
    revokeInviteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),

  /* ---- Subcontractor access (Team tier) ---- */
  inviteSubcontractor: authed(
    (d) =>
      z
        .object({
          email: z.string().trim().toLowerCase().email().max(200),
          companyName: z.string().trim().max(120).optional(),
          // Capped so one call cannot fan a single outside firm across an
          // entire workspace by accident.
          projectIds: z.array(z.string().uuid()).min(1).max(200),
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    inviteSubcontractorService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listSubcontractors: {
    handle: async (ctx: ServiceContext | null) => {
      if (!ctx) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      return listSubcontractorsService(ctx as never);
    },
  },
  setSubcontractorProjects: authed(
    (d) =>
      z
        .object({
          subcontractorId: z.string().uuid(),
          // Empty is allowed here, unlike on invite: taking the last project
          // away is how you park a firm without revoking them.
          projectIds: z.array(z.string().uuid()).max(200),
        })
        .parse(d),
    setSubcontractorProjectsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  revokeSubcontractor: authed(
    (d) => z.object({ subcontractorId: z.string().uuid() }).parse(d),
    revokeSubcontractorService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  lookupSubcontractorInvite: pub(
    (d) => z.object({ token: z.string().min(10).max(200) }).parse(d),
    lookupSubcontractorInviteService as (data: never) => Promise<unknown>,
  ),
  acceptSubcontractorInvite: authed(
    (d) => z.object({ token: z.string().min(10).max(200) }).parse(d),
    acceptSubcontractorInviteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  acceptSubcontractorInviteSignup: pub(
    (d) =>
      z
        .object({
          token: z.string().min(10).max(200),
          fullName: z.string().trim().min(1).max(120),
          password: z.string().min(8).max(200),
          // Where to mint the confirmation link, same as every other invite op.
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    acceptSubcontractorInviteSignupService as (data: never) => Promise<unknown>,
  ),
  removeMember: authed(
    (d) => z.object({ memberId: z.string().uuid() }).parse(d),
    removeMemberService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateMemberRole: authed(
    (d) =>
      z
        .object({
          memberId: z.string().uuid(),
          // `member` stays accepted: it is the historical spelling of Standard
          // and existing clients still send it. The service normalises.
          // Which of these a team may actually hold is a plan question, not a
          // parse one - `roleAllowedOnTier` decides that in the service.
          role: z.enum(["admin", "manager", "standard", "restricted", "member"]),
          // A position the company made up. It wins over `role`.
          positionId: z.string().uuid().nullish(),
        })
        .parse(d),
    updateMemberRoleService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  savePosition: authed(
    (d) =>
      z
        .object({
          id: z.string().uuid().optional(),
          name: z.string().trim().min(1).max(POSITION_NAME_MAX),
          permissions: z.array(z.enum(POSITION_PERMISSIONS)).max(POSITION_PERMISSIONS.length),
        })
        .parse(d),
    savePositionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deletePosition: authed(
    (d) => z.object({ id: z.string().uuid() }).parse(d),
    deletePositionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateMemberJobTitle: authed(
    (d) =>
      z
        .object({
          memberId: z.string().uuid(),
          jobTitle: z.string().trim().max(JOB_TITLE_MAX).nullable(),
        })
        .parse(d),
    updateMemberJobTitleService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setMemberProjects: authed(
    (d) =>
      z
        .object({
          memberId: z.string().uuid(),
          // Empty is allowed: taking every job away is how you park a
          // Restricted member without removing them from the team.
          projectIds: z.array(z.string().uuid()).max(500),
        })
        .parse(d),
    setMemberProjectsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getMemberProjects: authed(
    (d) => z.object({ memberId: z.string().uuid() }).parse(d),
    getMemberProjectsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  /*
   * The crew on a job, read from the project rather than from the roster. Same
   * `project_assignments` table as setMemberProjects - see the note above
   * `getProjectAssigneesService` for why one table serves both directions.
   */
  getProjectAssignees: authed(
    (d) =>
      z
        .object({
          // A list, because the projects grid asks about every visible card at
          // once. Capped at the page size a browser would ever render.
          projectIds: z.array(z.string().uuid()).max(200),
        })
        .parse(d),
    getProjectAssigneesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setProjectAssignees: authed(
    (d) =>
      z
        .object({
          projectId: z.string().uuid(),
          // Empty is allowed: it is how a job is unstaffed.
          userIds: z.array(z.string().uuid()).max(200),
        })
        .parse(d),
    setProjectAssigneesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  /*
   * Closing your own account. Required by Google Play, which has rejected a
   * support email address as the only route since 2024.
   */
  deleteMyAccount: authed(
    (d) => deleteMyAccountInputSchema.parse(d),
    deleteMyAccountService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  leaveTeam: {
    handle: async (ctx) => {
      if (!ctx) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      return leaveTeamService(ctx);
    },
  },
  lookupInvite: pub(
    (d) => z.object({ token: z.string().min(10).max(200) }).parse(d),
    lookupInviteService as (data: never) => Promise<unknown>,
  ),
  acceptInvite: authed(
    (d) => z.object({ token: z.string().min(10).max(200) }).parse(d),
    acceptInviteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  acceptInviteSignup: pub(
    (d) =>
      z
        .object({
          token: z.string().min(10).max(200),
          fullName: z.string().trim().min(1).max(120),
          password: z.string().min(8).max(200),
          /*
           * Where to mint the confirmation link. Every other invite op already
           * took this; this one did not, so the mail an invitee needs in order
           * to finish signing up always pointed at the production apex no
           * matter which host they accepted on - unusable from a preview
           * deploy or a local run, and one redirect hop away from www in
           * production.
           */
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    acceptInviteSignupService as (data: never) => Promise<unknown>,
  ),
  resendInvite: authed(
    (d) =>
      z
        .object({
          inviteId: z.string().uuid(),
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    resendInviteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  /*
   * Public, like `acceptInviteSignup`: the invitee it serves has an account
   * that cannot sign in yet, so there is no session to authenticate with. See
   * the service for why the token is a sufficient credential here.
   */
  resendInviteConfirmation: pub(
    (d) =>
      z
        .object({
          token: z.string().min(10).max(200),
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    resendInviteConfirmationService as (data: never) => Promise<unknown>,
  ),
  resendMemberConfirmation: authed(
    (d) =>
      z
        .object({
          memberId: z.string().uuid(),
          origin: z.string().url().max(300).optional(),
        })
        .parse(d),
    resendMemberConfirmationService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  getTeamActivity: {
    handle: async (ctx) => {
      if (!ctx) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      return getTeamActivityService(ctx);
    },
  },
  getProjectContributors: authed(
    (d) => z.object({ projectId: z.string().uuid() }).parse(d),
    getProjectContributorsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listProjectGroups: {
    handle: async (ctx) => {
      if (!ctx) throw Object.assign(new Error("Unauthorized"), { status: 401 });
      return listProjectGroupsService(ctx);
    },
  },
  getProjectGroup: authed(
    (d) => z.object({ groupId: z.string().uuid() }).parse(d),
    getProjectGroupService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createProjectGroup: authed(
    (d) =>
      z
        .object({
          name: z.string().trim().min(1).max(120),
          description: z.string().max(500).optional().nullable(),
          projectIds: z.array(z.string().uuid()).optional().default([]),
        })
        .parse(d),
    createProjectGroupService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateProjectGroup: authed(
    (d) =>
      z
        .object({
          id: z.string().uuid(),
          name: z.string().trim().min(1).max(120).optional(),
          description: z.string().max(500).nullable().optional(),
        })
        .parse(d),
    updateProjectGroupService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteProjectGroup: authed(
    (d) => z.object({ id: z.string().uuid() }).parse(d),
    deleteProjectGroupService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setGroupProjects: authed(
    (d) =>
      z
        .object({
          groupId: z.string().uuid(),
          projectIds: z.array(z.string().uuid()),
        })
        .parse(d),
    setGroupProjectsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  addProjectToGroup: authed(
    (d) =>
      z
        .object({
          groupId: z.string().uuid(),
          projectId: z.string().uuid(),
        })
        .parse(d),
    addProjectToGroupService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createWalkthroughSession: authed(
    (d) =>
      z
        .object({
          projectId: z.string().uuid(),
          title: z.string().min(1).max(160),
          /*
           * The real recording start for a walk recorded offline. Any string is
           * let through: `sessionStartedAt` falls back to now for one it cannot
           * trust, rather than a bad phone clock refusing the whole walk.
           */
          startedAt: z.string().max(64).optional(),
        })
        .parse(d),
    createWalkthroughSessionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  saveWalkthroughPhoto: authed(
    (d) =>
      z
        .object({
          projectId: z.string().uuid(),
          walkthroughId: z.string().uuid(),
          storagePath: z.string().min(1).max(500),
          /*
           * Declared here or zod strips it: the service writes `thumb_path`
           * from it, and without this every walkthrough snap from the phone
           * lost the thumbnail it had already uploaded.
           */
          thumbPath: z.string().min(1).max(600).nullable().optional(),
          sizeBytes: z.number().int().nonnegative(),
          caption: z.string().min(1).max(255),
          offsetSeconds: z.number().int().nonnegative().default(0),
          position: z.number().int().nonnegative().default(0),
          takenAt: z.string().min(1),
          latitude: z.number().nullable().optional(),
          longitude: z.number().nullable().optional(),
        })
        .parse(d),
    saveWalkthroughPhotoService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    /*
     * The phone now sends each snap from its offline outbox, which retries a
     * send whose response was lost. Keyed on the outbox row, a retry returns
     * the first result instead of writing a second photo.
     */
    { idempotent: true },
  ),
  finishWalkthroughSession: authed(
    (d) =>
      z
        .object({
          walkthroughId: z.string().uuid(),
          durationSeconds: z.number().int().positive(),
          liveTranscript: z.string().max(100_000).optional(),
        })
        .parse(d),
    finishWalkthroughSessionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  ensureWalkthroughPhotoLinks: authed(
    (d) =>
      z
        .object({
          walkthroughId: z.string().uuid(),
          photos: z
            .array(
              z.object({
                photoId: z.string().uuid(),
                offsetSeconds: z.number().int().nonnegative().default(0),
                position: z.number().int().nonnegative().default(0),
              }),
            )
            .max(200),
        })
        .parse(d),
    ensureWalkthroughPhotoLinksService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateWalkthroughVideoPath: authed(
    (d) =>
      z
        .object({
          walkthroughId: z.string().uuid(),
          videoPath: z.string().min(1).max(500),
          videoMimeType: z.string().min(1).max(100),
        })
        .parse(d),
    updateWalkthroughVideoPathService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setWalkthroughStatus: authed(
    (d) =>
      z
        .object({
          walkthroughId: z.string().uuid(),
          status: z.enum(["recording", "generating", "ready", "failed"]),
        })
        .parse(d),
    setWalkthroughStatusService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listProjectWalkthroughs: authed(
    (d) => z.object({ projectId: z.string().uuid() }).parse(d),
    listProjectWalkthroughsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  transcribeWalkthrough: authed(
    /*
     * `audioBase64` or `storagePath`, not both required. Web sends the bytes it
     * already holds; mobile records to a file and uploads it, so it sends the
     * path and the server reads the object rather than having the phone upload
     * the whole recording a second time as JSON. `background` answers at once
     * and leaves the outcome on the row for `getWalkthroughTranscription`.
     */
    (d) => transcribeWalkthroughInputSchema.parse(d),
    transcribeWalkthroughService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  /* Where the last transcription got to: what the retry buttons poll. Reads only. */
  getWalkthroughTranscription: authed(
    (d) => walkthroughTranscriptionInputSchema.parse(d),
    getWalkthroughTranscriptionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  /* A photo note spoken into the note editor, as text. Writes nothing. */
  transcribeVoiceNote: authed(
    (d) => transcribeVoiceNoteInputSchema.parse(d),
    transcribeVoiceNoteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  generateWalkthroughReport: authed(
    (d) => z.object({ walkthroughId: z.string().uuid() }).parse(d),
    generateWalkthroughReportService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  /*
   * Walkthrough Summaries: their own object type, their own ops.
   *
   * A summary used to be a `walkthroughs` row with a discriminator, so every
   * one of these had to be spelled as a walkthrough operation on something that
   * had never been walked. See domains/walkthroughs/summaries.ts.
   */
  listProjectSummaries: authed(
    (d) => listProjectSummariesInputSchema.parse(d),
    listProjectSummariesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getWalkthroughSummary: authed(
    (d) => getSummaryInputSchema.parse(d),
    getWalkthroughSummaryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // Idempotent, like every other LLM-spending op, so a retry cannot bill twice.
  generateSummaryFromPhotos: authed(
    (d) => generateSummaryFromPhotosInputSchema.parse(d),
    generateSummaryFromPhotosService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  // The Fast Summary Report. Returns the existing one unless `force`, so the
  // automatic publish after a recording cannot produce a second copy.
  generateSummaryForWalkthrough: authed(
    (d) => generateSummaryForWalkthroughInputSchema.parse(d),
    generateSummaryForWalkthroughService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  updateWalkthroughSummary: authed(
    (d) => updateSummaryInputSchema.parse(d),
    updateWalkthroughSummaryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setSummaryShare: authed(
    (d) => setSummaryShareInputSchema.parse(d),
    setSummaryShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteWalkthroughSummary: authed(
    (d) => deleteSummaryInputSchema.parse(d),
    deleteWalkthroughSummaryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicSummary: pub(
    (d) => publicSummaryInputSchema.parse(d),
    getPublicSummaryService as (data: never) => Promise<unknown>,
  ),
  // The AI narration behind a recorded walkthrough's Summary: timed chapters
  // for the player and one narration per captured photo. Idempotent because it
  // returns the stored payload unless `force` is set, so a retry re-reads
  // rather than re-spending.
  generateWalkthroughNarration: authed(
    (d) => walkthroughNarrationInputSchema.parse(d),
    generateWalkthroughNarrationService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  setWalkthroughShare: authed(
    (d) =>
      z
        .object({
          walkthroughId: z.string().uuid(),
          enable: z.boolean(),
        })
        .parse(d),
    setWalkthroughShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicWalkthrough: pub(
    (d) => z.object({ token: z.string().uuid() }).parse(d),
    getPublicWalkthroughService as (data: never) => Promise<unknown>,
  ),
  createReportFromWalkthrough: authed(
    (d) => createReportFromWalkInputSchema.parse(d),
    createReportFromWalkthroughService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // A Summary is a walkthrough, not a document - it writes a walkthroughs row
  // with source='summary'. Marked idempotent like every other LLM-spending op
  // so a retry can't bill twice.
  generateWalkthroughSummary: authed(
    (d) => generateWalkthroughSummaryInputSchema.parse(d),
    generateWalkthroughSummaryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  regenerateWalkthroughSummary: authed(
    (d) => regenerateWalkthroughSummaryInputSchema.parse(d),
    regenerateWalkthroughSummaryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listNotifications: authed(
    (d) => listNotificationsInputSchema.parse(d),
    listNotificationsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getUnreadNotificationCount: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getUnreadNotificationCountService(ctx);
    },
  },
  markNotificationRead: authed(
    (d) => markNotificationReadInputSchema.parse(d),
    markNotificationReadService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  markAllNotificationsRead: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return markAllNotificationsReadService(ctx);
    },
  },
  /*
   * Task collaboration. The task row itself is still written straight from the
   * browser through the Supabase client; these five cover the parts a browser
   * cannot do - reading a teammate's address, sending mail, and stamping the
   * delivery marker the client has no grant on.
   */
  listTaskCollaboration: authed(
    (d) => listTaskCollaborationInputSchema.parse(d),
    listTaskCollaborationService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createTaskComment: authed(
    (d) => createTaskCommentInputSchema.parse(d),
    createTaskCommentService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  deleteTaskComment: authed(
    (d) => deleteTaskCommentInputSchema.parse(d),
    deleteTaskCommentService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  addTaskWatchers: authed(
    (d) => addTaskWatchersInputSchema.parse(d),
    addTaskWatchersService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  removeTaskWatcher: authed(
    (d) => removeTaskWatcherInputSchema.parse(d),
    removeTaskWatcherService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  dispatchTaskNotifications: authed(
    (d) => dispatchTaskNotificationsInputSchema.parse(d),
    dispatchTaskNotificationsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  checkIsPlatformAdmin: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return checkIsPlatformAdminService(ctx);
    },
  },
  getAdminMetrics: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getAdminMetricsService(ctx);
    },
  },
  listPlatformUsers: authed(
    (d) => listPlatformUsersInputSchema.parse(d),
    listPlatformUsersService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setPlatformAdmin: authed(
    (d) => setPlatformAdminInputSchema.parse(d),
    setPlatformAdminService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listAllNotifications: authed(
    (d) => listAllNotificationsInputSchema.parse(d),
    listAllNotificationsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  sendAdminNotification: authed(
    (d) => sendAdminNotificationInputSchema.parse(d),
    sendAdminNotificationService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listPlatformTeams: authed(
    (d) => listPlatformTeamsInputSchema.parse(d),
    listPlatformTeamsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPlatformTeamDetail: authed(
    (d) => getPlatformTeamDetailInputSchema.parse(d),
    getPlatformTeamDetailService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  syncTeamBilling: authed(
    (d) => syncTeamBillingInputSchema.parse(d),
    syncTeamBillingService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listAdminAuditLog: authed(
    (d) => listAdminAuditLogInputSchema.parse(d),
    listAdminAuditLogService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listTeamDirectory: authed(
    (d) => listTeamDirectoryInputSchema.parse(d),
    listTeamDirectoryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getTeamIndustryMix: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getTeamIndustryMixService(ctx);
    },
  },
  exportTeams: authed(
    (d) => exportTeamsInputSchema.parse(d),
    exportTeamsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listUserDirectory: authed(
    (d) => listUserDirectoryInputSchema.parse(d),
    listUserDirectoryService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createPlatformUser: authed(
    (d) => createPlatformUserInputSchema.parse(d),
    createPlatformUserService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    // Safe to replay: a retried request carrying the same key returns the
    // first result rather than creating a second account. Two *separate*
    // submissions carry two keys, and the 409 on an existing profile is what
    // stops those.
    { idempotent: true },
  ),
  setAdminRole: authed(
    (d) => setAdminRoleInputSchema.parse(d),
    setAdminRoleService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listUserNotes: authed(
    (d) => listUserNotesInputSchema.parse(d),
    listUserNotesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  addUserNote: authed(
    (d) => addUserNoteInputSchema.parse(d),
    addUserNoteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  setUserTeamRole: authed(
    (d) => setUserTeamRoleInputSchema.parse(d),
    setUserTeamRoleService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  runBulkUserAction: authed(
    (d) => bulkUserActionInputSchema.parse(d),
    runBulkUserActionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  exportUsers: authed(
    (d) => exportUsersInputSchema.parse(d),
    exportUsersService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPlatformUserDetail: authed(
    (d) => getPlatformUserDetailInputSchema.parse(d),
    getPlatformUserDetailService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  runUserSupportAction: authed(
    (d) => userSupportActionInputSchema.parse(d),
    runUserSupportActionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  deletePlatformUser: authed(
    (d) => deletePlatformUserInputSchema.parse(d),
    deletePlatformUserService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  getTeamBilling: authed(
    (d) => getTeamBillingInputSchema.parse(d),
    getTeamBillingService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  overrideTeamPlan: authed(
    (d) => overrideTeamPlanInputSchema.parse(d),
    overrideTeamPlanService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  manageTeamSubscription: authed(
    (d) => manageTeamSubscriptionInputSchema.parse(d),
    manageTeamSubscriptionService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  getBillingReconciliation: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getBillingReconciliationService(ctx);
    },
  },
  listShareLinks: authed(
    (d) => listShareLinksInputSchema.parse(d),
    listShareLinksService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  revokeShareLinks: authed(
    (d) => revokeShareLinksInputSchema.parse(d),
    revokeShareLinksService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  getApiHealth: authed(
    (d) => getApiHealthInputSchema.parse(d),
    getApiHealthService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listJobRuns: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listJobRunsService(ctx);
    },
  },
  getPlatformUsage: authed(
    (d) => getPlatformUsageInputSchema.parse(d),
    getPlatformUsageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getContentLibrary: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getContentLibraryService(ctx);
    },
  },
  listFeedback: authed(
    (d) => listFeedbackInputSchema.parse(d),
    listFeedbackService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getFeedbackSummary: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getFeedbackSummaryService(ctx);
    },
  },
  setFeedbackStatus: authed(
    (d) => setFeedbackStatusInputSchema.parse(d),
    setFeedbackStatusService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  replyToFeedback: authed(
    (d) => replyToFeedbackInputSchema.parse(d),
    replyToFeedbackService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listReviewLinks: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listReviewLinksService(ctx);
    },
  },
  setReviewLinks: authed(
    (d) => setReviewLinksInputSchema.parse(d),
    setReviewLinksService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listProjectBoards: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listProjectBoardsService(ctx);
    },
  },
  createProjectBoard: authed(
    (d) => createProjectBoardInputSchema.parse(d),
    createProjectBoardService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateProjectBoard: authed(
    (d) => updateProjectBoardInputSchema.parse(d),
    updateProjectBoardService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteProjectBoard: authed(
    (d) => deleteProjectBoardInputSchema.parse(d),
    deleteProjectBoardService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setProjectPipelineStage: authed(
    (d) => setProjectPipelineStageInputSchema.parse(d),
    setProjectPipelineStageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listShowcases: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listShowcasesService(ctx);
    },
  },
  getShowcase: authed(
    (d) => getShowcaseInputSchema.parse(d),
    getShowcaseService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createShowcase: authed(
    (d) => createShowcaseInputSchema.parse(d),
    createShowcaseService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateShowcase: authed(
    (d) => updateShowcaseInputSchema.parse(d),
    updateShowcaseService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteShowcase: authed(
    (d) => deleteShowcaseInputSchema.parse(d),
    deleteShowcaseService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setShowcaseItems: authed(
    (d) => setShowcaseItemsInputSchema.parse(d),
    setShowcaseItemsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listTimelineActivity: authed(
    (d) => listTimelineActivityInputSchema.parse(d),
    listTimelineActivityService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createShowcaseFromProject: authed(
    (d) => createShowcaseFromProjectInputSchema.parse(d),
    createShowcaseFromProjectService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setShowcaseSections: authed(
    (d) => setShowcaseSectionsInputSchema.parse(d),
    setShowcaseSectionsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setShowcaseShare: authed(
    (d) => setShowcaseShareInputSchema.parse(d),
    setShowcaseShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicShowcase: pub(
    (d) => publicShowcaseInputSchema.parse(d),
    getPublicShowcaseService as (data: never) => Promise<unknown>,
  ),
  listProjectDocumentTree: authed(
    (d) => listProjectDocumentTreeInputSchema.parse(d),
    listProjectDocumentTreeService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  listReportPages: authed(
    (d) => listReportPagesInputSchema.parse(d ?? {}),
    listReportPagesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createDocumentFolder: authed(
    (d) => createDocumentFolderInputSchema.parse(d),
    createDocumentFolderService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  renameDocumentFolder: authed(
    (d) => renameDocumentFolderInputSchema.parse(d),
    renameDocumentFolderService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteDocumentFolder: authed(
    (d) => deleteDocumentFolderInputSchema.parse(d),
    deleteDocumentFolderService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  moveDocumentFolder: authed(
    (d) => moveDocumentFolderInputSchema.parse(d),
    moveDocumentFolderService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  moveDocument: authed(
    (d) => moveDocumentInputSchema.parse(d),
    moveDocumentService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createProjectPage: authed(
    (d) => createProjectPageInputSchema.parse(d),
    createProjectPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // Somebody's own PDF, to put boxes on; see domains/projects/pdf-pages.ts.
  createPdfPage: authed(
    (d) => createPdfPageInputSchema.parse(d),
    createPdfPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getProjectPage: authed(
    (d) => getProjectPageInputSchema.parse(d),
    getProjectPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateProjectPage: authed(
    (d) => updateProjectPageInputSchema.parse(d),
    updateProjectPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteProjectPage: authed(
    (d) => deleteProjectPageInputSchema.parse(d),
    deleteProjectPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  duplicateProjectPage: authed(
    (d) => duplicateProjectPageInputSchema.parse(d),
    duplicateProjectPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  /*
   * The Daily Log is the one AI artefact nobody asks for: the capture flow
   * fires this when an upload session finishes and the log is simply there.
   * Idempotent so a retried upload cannot append the same session twice.
   */
  autoDailyLog: authed(
    (d) => autoDailyLogInputSchema.parse(d),
    autoDailyLogService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listProjectDailyLogs: authed(
    (d) => listProjectDailyLogsInputSchema.parse(d),
    listProjectDailyLogsService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  /*
   * The whole-job Report: reads every photo on the project, its labels and its
   * metadata, and the client fields off the project itself. Not tied to a
   * walkthrough and not given a photo selection - it reads the job.
   */
  generateComprehensiveReport: authed(
    (d) => comprehensiveReportInputSchema.parse(d),
    generateComprehensiveReportService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  /** The AI report, from the whole job or from picked photos. */
  generateFullReport: authed(
    (d) => fullReportInputSchema.parse(d),
    generateFullReportService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  generateProjectPage: authed(
    (d) => generateProjectPageInputSchema.parse(d),
    generateProjectPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  listDocumentTemplates: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listDocumentTemplatesService(ctx);
    },
  },
  getDocumentTemplate: authed(
    (d) => getDocumentTemplateInputSchema.parse(d),
    getDocumentTemplateService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // "Change with AI" in the template editor. Returns the change; saves nothing.
  getTemplateAiStatus: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getTemplateAiStatusService(ctx);
    },
  },
  editTemplateWithAi: authed(
    (d) => editTemplateWithAiInputSchema.parse(d),
    editTemplateWithAiService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  // The same for a checklist template. Shares its limit and its switch.
  editChecklistWithAi: authed(
    (d) => editChecklistWithAiInputSchema.parse(d),
    editChecklistWithAiService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  draftTasksFromNote: authed(
    (d) => draftTasksFromNoteInputSchema.parse(d),
    draftTasksFromNoteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  // What "Use in a project" asks before it creates anything: the body, plus
  // every merge field paired with the value that project fills it with.
  previewDocumentTemplate: authed(
    (d) => previewDocumentTemplateInputSchema.parse(d),
    previewDocumentTemplateService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  createPageFromTemplate: authed(
    (d) => createPageFromTemplateInputSchema.parse(d),
    createPageFromTemplateService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  savePageAsTemplate: authed(
    (d) => savePageAsTemplateInputSchema.parse(d),
    savePageAsTemplateService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // The alternative to the line above: improve the template this document came
  // from, rather than leaving a near-copy of it in the library beside it.
  updateTemplateFromPage: authed(
    (d) => updateTemplateFromPageInputSchema.parse(d),
    updateTemplateFromPageService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setProjectPageShare: authed(
    (d) => setProjectPageShareInputSchema.parse(d),
    setProjectPageShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicProjectPage: pub(
    (d) => publicProjectPageInputSchema.parse(d),
    getPublicProjectPageService as (data: never) => Promise<unknown>,
  ),
  // The project's own public link - what its printed QR code resolves to.
  // See domains/projects/public-share.ts.
  getProjectShare: authed(
    (d) => getProjectShareInputSchema.parse(d),
    getProjectShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  // What the QR dialog opens with: a read that publishes the link if - and only
  // if - nobody has ever chosen either way. `authed`, and it writes, so it is
  // covered by scripts/security-idor-check.mjs alongside setProjectShare.
  ensureProjectShare: authed(
    (d) => ensureProjectShareInputSchema.parse(d),
    ensureProjectShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  setProjectShare: authed(
    (d) => setProjectShareInputSchema.parse(d),
    setProjectShareService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicProjectShare: pub(
    (d) => publicProjectShareInputSchema.parse(d),
    getPublicProjectShareService as (data: never) => Promise<unknown>,
  ),
  // Checklists and workflows share one payload shape and one browser-side
  // document renderer; see domains/projects/field-records.ts.
  getPublicChecklist: pub(
    (d) => publicFieldRecordInputSchema.parse(d),
    getPublicChecklistService as (data: never) => Promise<unknown>,
  ),
  getPublicWorkflow: pub(
    (d) => publicFieldRecordInputSchema.parse(d),
    getPublicWorkflowService as (data: never) => Promise<unknown>,
  ),
  generatePagePdf: authed(
    (d) => generatePagePdfInputSchema.parse(d),
    generatePagePdfService as (ctx: ServiceContext, data: never) => Promise<unknown>,
    { idempotent: true },
  ),
  getPublicProjectPagePdf: pub(
    (d) => publicPagePdfInputSchema.parse(d),
    getPublicProjectPagePdfService as (data: never) => Promise<unknown>,
  ),
  listTextSnippets: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return listTextSnippetsService(ctx);
    },
  },
  createTextSnippet: authed(
    (d) => createTextSnippetInputSchema.parse(d),
    createTextSnippetService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  updateTextSnippet: authed(
    (d) => updateTextSnippetInputSchema.parse(d),
    updateTextSnippetService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  deleteTextSnippet: authed(
    (d) => deleteTextSnippetInputSchema.parse(d),
    deleteTextSnippetService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),

  // ---- portfolio site -----------------------------------------------------
  getMyPortfolio: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return getMyPortfolioService(ctx);
    },
  },
  updatePortfolio: authed(
    (d) => updatePortfolioInputSchema.parse(d),
    updatePortfolioService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  checkPortfolioSlug: authed(
    (d) => checkPortfolioSlugInputSchema.parse(d),
    checkPortfolioSlugService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  rotatePortfolioEmbedKey: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return rotatePortfolioEmbedKeyService(ctx);
    },
  },
  updateShowcaseSite: authed(
    (d) => updateShowcaseSiteInputSchema.parse(d),
    updateShowcaseSiteService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  lookupGoogleBusiness: authed(
    (d) => lookupGoogleBusinessInputSchema.parse(d),
    lookupGoogleBusinessService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  connectGoogleBusiness: authed(
    (d) => connectGoogleBusinessInputSchema.parse(d),
    connectGoogleBusinessService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  refreshGoogleBusiness: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return refreshGoogleBusinessService(ctx);
    },
  },
  disconnectGoogleBusiness: {
    handle: async (ctx) => {
      if (!ctx) throw new AuthError("Unauthorized");
      return disconnectGoogleBusinessService(ctx);
    },
  },
  reorderPortfolioShowcases: authed(
    (d) => reorderPortfolioShowcasesInputSchema.parse(d),
    reorderPortfolioShowcasesService as (ctx: ServiceContext, data: never) => Promise<unknown>,
  ),
  getPublicPortfolio: pub(
    (d) => publicPortfolioInputSchema.parse(d),
    getPublicPortfolioService as (data: never) => Promise<unknown>,
  ),
  getPublicPortfolioShowcase: pub(
    (d) => publicPortfolioShowcaseInputSchema.parse(d),
    getPublicPortfolioShowcaseService as (data: never) => Promise<unknown>,
  ),
  getPortfolioEmbed: pub(
    (d) => portfolioEmbedInputSchema.parse(d),
    getPortfolioEmbedService as (data: never) => Promise<unknown>,
  ),
  // Consumed by sitemap.xml, which is itself anonymous.
  listPublicPortfolioUrls: {
    public: true,
    handle: async () => listPublicPortfolioUrlsService(),
  },
};

export const PUBLIC_RPC_OPS = new Set(
  Object.entries(rpcRegistry)
    .filter(([, entry]) => entry.public)
    .map(([name]) => name),
);

const rpcBodySchema = z.object({
  op: z.string().min(1),
  data: z.unknown().optional(),
});

export { rpcBodySchema };
