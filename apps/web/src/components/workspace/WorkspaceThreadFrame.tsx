import { WorkspaceBrowserHost } from "./WorkspaceBrowserHost";
import { selectActiveRightPanel, useRightPanelStore } from "~/rightPanelStore";
import { usePreviewAvailable } from "~/browser/previewRuntime";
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
  AuthPreviewOperateScope,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, FolderOpen, MessageSquare, MoreHorizontal, Plus } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useEnvironment, usePrimaryEnvironmentId } from "~/state/environments";
import { useProject, useVisibleThreadShells } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useResizableWidth } from "~/hooks/useResizableWidth";
import { WorkspaceColumnResize } from "./WorkspaceColumnResize";
import { observeResize } from "~/lib/observeResize";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { WorkspaceAgentHeader } from "./WorkspaceAgentHeader";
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
  const threadRef = environmentId && threadId ? scopeThreadRef(environmentId, threadId) : null;
  const browserAvailable = usePreviewAvailable(environmentId);
  const canBrowse = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const browserOpen = useRightPanelStore(
    (s) => selectActiveRightPanel(s.byThreadKey, threadRef) === "preview",
  );
  const [browserButton, setBrowserButton] = useState<HTMLDivElement | null>(null);
  const [browserPanel, setBrowserPanel] = useState<HTMLDivElement | null>(null);
  const wide = useMediaQuery("lg");
  const [agentChoice, setAgentChoice] = useState<boolean | null>(null);
  const agentOpen = agentChoice ?? wide;
  const [frameWidth, setFrameWidth] = useState(1440);
  const agentMax = Math.min(620, Math.max(280, frameWidth - 600));
  const agentPanel = useResizableWidth({
    storageKey: "workspace.project.agentWidth",
    minWidth: 280,
    maxWidth: agentMax,
    defaultWidth: Math.max(296, Math.min(384, Math.round(frameWidth * 0.21))),
    edge: "left",
  });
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
          className={
            files
              ? "gap-2 border-b bg-background pe-3 text-xs [--workspace-topbar-height:44px]"
              : "border-b border-border bg-background pr-24 sm:pr-28"
          }
        >
          {files && (
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={() => {
                show(null);
                void navigate({ to: "/" });
              }}
            >
              <ArrowLeft />
              {gt`Home`}
            </Button>
          )}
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
          {files && (
            <Button
              size="sm"
              variant={agentOpen ? "secondary" : "ghost"}
              aria-pressed={agentOpen}
              onClick={() => setAgentChoice(!agentOpen)}
            >
              <MessageSquare />
              {gt`Agent`}
            </Button>
          )}
          {!files && cwd && (
            <Button size="sm" onClick={() => show(key)}>
              <FolderOpen />
              {gt`Project & Files`}
            </Button>
          )}
        </WorkspacePageHeader>
      )}
      {details && !project.isScratch && !files && (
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
      <div
        className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
        ref={(node) => {
          if (!files || !node) return;
          const measure = () => setFrameWidth(node.clientWidth);
          measure();
          return observeResize(node, measure);
        }}
      >
        {files && (
          <div className="flex min-h-0 min-w-0 flex-1">
            <WorkspaceProjectFiles
              key={key}
              cwd={cwd}
              browser={
                threadRef && canBrowse && browserAvailable
                  ? {
                      open: browserOpen,
                      setButton: setBrowserButton,
                      setPanel: setBrowserPanel,
                      close: () => useRightPanelStore.getState().close(threadRef),
                    }
                  : undefined
              }
              writing={writing}
              tabs={tabs}
              onToggleSplit={() => toggleSplit(folder)}
              onSelectPath={(path) => selectPath(folder, path)}
              onClosePath={(path) => closePath(folder, path)}
              environmentId={project.environmentId}
              journalism={info.journalism}
              revision={active?.latestRun?.completedAt ?? null}
              navigatorFooter={
                environmentId === primary ? <WorkspaceReview projectId={project.id} /> : null
              }
            />
          </div>
        )}
        <div
          style={
            files && wide
              ? ({ "--resizable-width": agentPanel.width + "px" } as CSSProperties)
              : undefined
          }
          className={
            files
              ? agentOpen
                ? "absolute inset-y-0 right-0 z-20 flex w-[min(100%,22rem)] min-w-0 flex-col border-l bg-background shadow-lg lg:relative lg:z-auto lg:w-(--resizable-width) lg:shrink-0 lg:shadow-none [&_[data-chat-header]]:hidden [&_[data-workspace-titlebar-controls]]:hidden"
                : "hidden"
              : "flex min-h-0 min-w-0 flex-1 flex-col"
          }
        >
          {files && agentOpen && wide && (
            <WorkspaceColumnResize
              panel={agentPanel}
              edge="left"
              min={280}
              max={agentMax}
              label={gt`Resize agent panel`}
            />
          )}
          {files && agentOpen && (
            <WorkspaceAgentHeader
              phase={env?.connection.phase ?? "offline"}
              threads={threads}
              main={main ?? null}
              current={threadId}
              scratch={!!project.isScratch}
              onOpen={(id) =>
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: scopeThreadRef(project.environmentId, id),
                })
              }
              onNewSideChat={
                committed && ref ? () => void openDraft(ref, { envMode: "local" }) : null
              }
              onExpand={() => show(null)}
              onClose={() => setAgentChoice(false)}
            />
          )}
          <WorkspaceBrowserHost
            value={files ? { button: browserButton, panel: browserPanel } : null}
          >
            {children}
          </WorkspaceBrowserHost>
        </div>
      </div>
    </>
  );
}
