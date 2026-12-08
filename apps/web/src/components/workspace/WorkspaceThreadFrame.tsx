import { T, useGT } from "gt-react";
import { threadRuntimeCanArchive } from "@t3tools/client-runtime/state/models";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { FolderOpen, MessageSquare, MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useEnvironment, usePrimaryEnvironmentId } from "~/state/environments";
import { useProject, useVisibleThreadShells } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { isElectron } from "~/env";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import { isWorkspaceDraft } from "./workspaceDraftIdentity";
import { useWorkspaceFileHost } from "./useWorkspaceFileHost";
import { WorkspaceProjectFiles } from "./WorkspaceProjectFiles";
import { WorkspaceReview } from "./WorkspaceReview";
import { openWorkspaceDialog } from "./WorkspaceDialog";
import {
  emptyWorkspaceTabs,
  PERSONAL,
  useSaveOrganization,
  useWorkspacePanel,
  visibleProjectThreads,
  workspaceAreas,
} from "./workspaceOrganization";

export function WorkspaceThreadFrame({
  environmentId,
  projectId,
  threadId,
  committed,
  workingDirectory,
  background,
  children,
}: {
  environmentId: EnvironmentId | null;
  projectId: ProjectId | null;
  threadId: ThreadId | null;
  committed: boolean;
  workingDirectory: string | null;
  background: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const ref = environmentId && projectId ? scopeProjectRef(environmentId, projectId) : null;
  const project = useProject(ref);
  const env = useEnvironment(environmentId);
  const primary = usePrimaryEnvironmentId();
  const canSave = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const settings = env?.serverConfig?.settings;
  const visible = useVisibleThreadShells();
  const threads = project ? visibleProjectThreads(project, visible) : [];
  const active = threads.find((t) => t.id === threadId);
  const promotionPending =
    !!active &&
    (!threadRuntimeCanArchive(active.runtime) ||
      (active.latestRun != null && active.latestRun.completedAt === null) ||
      active.hasPendingApprovals ||
      active.hasPendingUserInput);
  const promotionHint = gt`Finish or stop the current turn to promote this chat.`;
  const area = project ? (settings?.workspaceProjectAreas[project.id] ?? PERSONAL) : PERSONAL;
  const info = workspaceAreas(settings)[area] ?? { name: gt`My workspace`, journalism: false };
  const knownMain = project ? settings?.workspaceMainThreads[project.id] : null;
  const main = knownMain ?? threads[0]?.id;
  const key =
    project?.isScratch && threadId && environmentId
      ? scopedThreadKey(scopeThreadRef(environmentId, threadId))
      : ref
        ? scopedProjectKey(ref)
        : null;
  const cwd = workingDirectory ?? (project?.isScratch ? null : (project?.workspaceRoot ?? null));
  const folder = JSON.stringify([environmentId, cwd]);
  const tabs = useWorkspacePanel((s) => s.tabs[folder] ?? emptyWorkspaceTabs);
  const selectPath = useWorkspacePanel((s) => s.select);
  const closePath = useWorkspacePanel((s) => s.closeTab);
  const toggleSplit = useWorkspacePanel((s) => s.toggleSplit);
  const writing = !!tabs.draftPath && (tabs.split || isWorkspaceDraft(tabs.selectedPath ?? ""));
  const [writingChatOpen, setWritingChatOpen] = useState(false);
  useWorkspaceFileHost(environmentId, threadId, key, cwd, folder, background);
  const show = useWorkspacePanel((s) => s.show);
  const files =
    useWorkspacePanel((s) => s.fileProjectKey) === key &&
    !!key &&
    !!project &&
    !!cwd &&
    !background;
  const openDraft = useNewThreadHandler();
  const navigate = useNavigate();
  const save = useSaveOrganization();
  const attempted = useRef("");
  const firstThreadId = threads[0]?.id;
  const projectToClaim =
    project &&
    !project.isScratch &&
    committed &&
    settings &&
    canSave &&
    !knownMain &&
    threadId &&
    firstThreadId === threadId
      ? project.id
      : null;
  const claim = useEffectEvent(
    async (environment: EnvironmentId, id: ProjectId, firstThread: ThreadId) => {
      const claimKey = JSON.stringify([environment, id, firstThread]);
      if (attempted.current === claimKey) return;
      attempted.current = claimKey;
      await save(environment, { workspaceMainThreads: { [id]: firstThread } });
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the first send commits the native thread that can be saved as Main across clients.
  useEffect(() => {
    if (environmentId && projectToClaim && threadId)
      void claim(environmentId, projectToClaim, threadId);
  }, [environmentId, projectToClaim, threadId]);
  const details = project && ref && (!project.isScratch || committed);
  return (
    <>
      {details && (
        <WorkspacePageHeader
          electron={isElectron}
          className="border-b border-border bg-background pr-24 sm:pr-28"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
            <span className="hidden truncate text-muted-foreground sm:block">
              {project.isScratch ? gt`Quick Chats` : info.name}
            </span>
            <span aria-hidden className="hidden text-muted-foreground sm:inline">
              /
            </span>
            <span className="truncate font-semibold">
              {project.isScratch ? (active?.title ?? gt`Quick chat`) : project.title}
            </span>
          </div>
          {project.isScratch && threadId ? (
            <SharedTooltipTrigger
              render={<span className="inline-flex shrink-0" />}
              label={promotionHint}
              side="bottom"
              disabled={!promotionPending}
            >
              <Button
                disabled={promotionPending}
                aria-description={promotionPending ? promotionHint : undefined}
                size="sm"
                variant="outline"
                onClick={() =>
                  openWorkspaceDialog({
                    kind: "promote",
                    environmentId: project.environmentId,
                    threadId,
                    name: active?.title ?? gt`Untitled project`,
                  })
                }
              >
                <T>Promote to project</T>
              </Button>
            </SharedTooltipTrigger>
          ) : (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Project settings`}
                onClick={() =>
                  openWorkspaceDialog({
                    kind: "editProject",
                    environmentId: project.environmentId,
                    projectId: project.id,
                    area,
                    name: project.title,
                  })
                }
              >
                <MoreHorizontal />
              </Button>
            </>
          )}
          {files && writing && (
            <Button
              className="hidden lg:inline-flex"
              size="sm"
              variant={writingChatOpen ? "outline" : "ghost"}
              aria-pressed={writingChatOpen}
              onClick={() => setWritingChatOpen(!writingChatOpen)}
            >
              <MessageSquare />
              {gt`Agent`}
            </Button>
          )}
          {cwd && (
            <Button
              size="sm"
              variant={files ? "outline" : "default"}
              onClick={() => show(files ? null : key)}
            >
              {files ? <MessageSquare /> : <FolderOpen />}
              {files ? gt`Back to chat` : gt`Project & Files`}
            </Button>
          )}
        </WorkspacePageHeader>
      )}
      {details && !project.isScratch && (!files || !writing || writingChatOpen) && (
        <div className="flex min-h-8 shrink-0 items-center gap-1.5 border-b border-border px-3">
          <Select
            value={threadId ?? ""}
            onValueChange={(value) => {
              const t = threads.find((x) => x.id === value);
              if (t)
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: scopeThreadRef(t.environmentId, t.id),
                });
            }}
          >
            <SelectTrigger size="xs" variant="ghost" aria-label={gt`Project conversations`}>
              {!committed
                ? threads.length
                  ? gt`New side chat`
                  : gt`Main chat`
                : threadId === main
                  ? gt`Main chat`
                  : (active?.title ?? gt`Side chat`)}
            </SelectTrigger>
            <SelectPopup>
              {threads.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.id === main ? gt`Main chat` : t.title}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {committed && (
            <Button
              size="xs"
              variant="ghost-muted"
              aria-label={gt`New side chat`}
              onClick={() => void openDraft(ref, { envMode: "local" })}
            >
              <Plus />
              <T>Side chat</T>
            </Button>
          )}
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {files && (
          <div className="flex min-h-0 min-w-0 flex-1 border-r border-border">
            <WorkspaceProjectFiles
              key={key}
              cwd={cwd}
              writing={writing}
              tabs={tabs}
              onToggleSplit={() => toggleSplit(folder)}
              onSelectPath={(path) => selectPath(folder, path)}
              onClosePath={(path) => closePath(folder, path)}
              environmentId={project.environmentId}
              projectName={project.isScratch ? (active?.title ?? project.title) : project.title}
              journalism={info.journalism}
              revision={active?.latestRun?.completedAt ?? null}
            />
          </div>
        )}
        <div
          className={
            files
              ? writing && !writingChatOpen
                ? "hidden"
                : "hidden min-h-0 w-[clamp(22.8rem,26vw,25rem)] shrink-0 flex-col lg:flex"
              : "flex min-h-0 min-w-0 flex-1 flex-col"
          }
        >
          {children}
        </div>
      </div>
      {files && !writing && project && environmentId === primary && (
        <div className="max-h-40 shrink-0 overflow-auto border-t border-border">
          <WorkspaceReview projectId={project.id} />
        </div>
      )}
    </>
  );
}
