import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemWriteScope,
  AuthOrchestrationOperateScope,
  PROJECT_FILE_IMPORT_MAX_BYTES,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  BookOpen,
  Columns2,
  Feather,
  FilePenLine,
  FileText,
  FileSpreadsheet,
  Globe2,
  Image as ImageIcon,
  PanelLeft,
  FolderOpen,
  Plus,
  X,
  RefreshCw,
} from "lucide-react";
import { lazy, Suspense, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  getUnsavedProjectFileQueryData,
  useProjectEntriesQuery,
} from "~/components/files/projectFilesQueryState";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { readFileAsDataUrl } from "~/lib/imageCompression";
import { observeResize } from "~/lib/observeResize";
import { workspaceWebPageIdentity } from "./workspaceWebPageIdentity";
import { cn, getLocalFileManagerName } from "~/lib/utils";
import { useEnvironment } from "~/state/environments";
import { shellEnvironment } from "~/state/shell";
import { useLiveRefresh, LIVE_REFRESH_MIN_INTERVAL_MS } from "~/hooks/useLiveRefresh";
import { isWorkspaceDraft, workspaceDocumentTitle } from "./workspaceDraftIdentity";
import type { WorkspaceFileTabs } from "./workspaceOrganization";
import { useResizableWidth } from "~/hooks/useResizableWidth";
import { WorkspaceColumnResize } from "./WorkspaceColumnResize";
import { WorkspaceFileBucket } from "./WorkspaceFileTree";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

const FileStage = lazy(() => import("./WorkspaceFileStage"));
const referenceColumn =
  "col-start-1 row-start-2 border-t @min-[40rem]/stage:col-start-2 @min-[40rem]/stage:row-start-1 @min-[40rem]/stage:border-t-0 @min-[40rem]/stage:border-l";
const directories = ["docs", "sources", "artifacts"] as const;
type Bucket = (typeof directories)[number];

interface Location {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
}
function projectTabIcon(path: string) {
  if (isWorkspaceDraft(path)) return Feather;
  if (workspaceWebPageIdentity(path)) return Globe2;
  if (/\.(csv|tsv|xlsx?|ods)$/i.test(path)) return FileSpreadsheet;
  if (/\.(png|jpe?g|webp|gif|svg|avif|tiff?)$/i.test(path)) return ImageIcon;
  return FileText;
}

function validFilename(name: string) {
  return !!name.trim() && !name.startsWith(".") && !/[/\\\p{Cc}]/u.test(name) && name.length < 240;
}

export function WorkspaceProjectFiles(
  props: Location & {
    readonly navigatorFooter?: ReactNode;
    readonly browser?:
      | {
          open: boolean;
          setButton: (node: HTMLDivElement | null) => void;
          setPanel: (node: HTMLDivElement | null) => void;
          close: () => void;
        }
      | undefined;
    readonly tabs: WorkspaceFileTabs;
    readonly writing: boolean;
    readonly onToggleSplit: () => void;
    readonly onSelectPath: (path: string | null) => void;
    readonly onClosePath: (path: string) => void;
    readonly journalism?: boolean;
    readonly revision?: string | null;
  },
) {
  const gt = useGT();
  const messages = useMessages();
  const { tabs } = props;
  const { selectedPath: selected, draftPath, referencePath, openPaths } = tabs;
  const browserOpen = props.browser?.open === true;
  const [browserSplit, setBrowserSplit] = useState<boolean | null>(null);
  const split = browserOpen
    ? !!draftPath && (browserSplit ?? (tabs.split || selected === draftPath))
    : tabs.split;
  const [paneWidth, setPaneWidth] = useState(960);
  const [folderChoice, showFolder] = useState<boolean | null>(null);
  const drawer = paneWidth < (split ? 840 : 600);
  const navigatorMax = Math.max(192, Math.min(400, paneWidth - (split ? 640 : 360)));
  const navigatorPanel = useResizableWidth({
    storageKey: "workspace.project.navigatorWidth",
    minWidth: 192,
    maxWidth: navigatorMax,
    defaultWidth: Math.min(280, Math.round(paneWidth * 0.2)),
    edge: "right",
  });
  const folderVisible = folderChoice ?? !drawer;
  const [choosingReference, setChoosingReference] = useState<string | null>(null);
  const chooserVisible =
    !browserOpen && split && (!referencePath || choosingReference === referencePath);
  const select = (path: string | null) => {
    if (browserOpen) {
      if (path && isWorkspaceDraft(path)) setBrowserSplit(true);
      else {
        if (draftPath && split !== tabs.split) props.onToggleSplit();
        props.browser?.close();
      }
    }
    setChoosingReference(null);
    if (drawer) showFolder(null);
    props.onSelectPath(path);
  };
  const activatePane = (path: string) => {
    if (split && selected !== path) props.onSelectPath(path);
  };
  const [previewVersion, refreshPreview] = useState(0);
  const [listingVersion, setListingVersion] = useState(Date.now);
  const revision = JSON.stringify([props.revision, previewVersion]);
  const treeRevision = JSON.stringify([revision, listingVersion]);
  useLiveRefresh(() => setListingVersion((v) => v + 1), {
    key: JSON.stringify(["workspace-folders", props.environmentId, props.cwd]),
    intervalMs: LIVE_REFRESH_MIN_INTERVAL_MS,
  });
  const root = useProjectEntriesQuery(props.environmentId, props.cwd, "", treeRevision, messages, {
    workspaceFiles: true,
  });
  const rootData = root.data;
  const host = useEnvironment(props.environmentId);
  const canOpenFolder = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const openFolder = useAtomCommand(shellEnvironment.openInEditor);
  const hostPlatform = host?.serverConfig?.environment.platform.os ?? navigator.platform;
  const fileManagerName = getLocalFileManagerName(
    hostPlatform === "darwin" ? "Mac" : hostPlatform,
    messages,
  );
  const canWrite = useEnvironmentScope(props.environmentId, AuthFilesystemWriteScope);
  const write = useAtomCommand(projectEnvironment.createFile, { reportFailure: false });
  const move = useAtomCommand(projectEnvironment.moveFile, { reportFailure: false });
  const [newDraft, setNewDraft] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const importBucket = useRef<Bucket>("sources");

  const create = async (bucket: Bucket, name: string, contents: string, binary: boolean) => {
    const relativePath = bucket + "/" + name;
    const result = await write({
      environmentId: props.environmentId,
      input: {
        cwd: props.cwd,
        relativePath,
        contents,
        ...(binary ? { encoding: "base64" as const } : {}),
      },
    });
    if (result._tag === "Failure") {
      const detail = thrownErrorMessage(squashAtomCommandFailure(result), messages);
      throw new Error(detail ?? gt`Could not create the file. Check the name and try again.`);
    }
    select(result.value.relativePath);
    setListingVersion((v) => v + 1);
  };

  const saveDraft = async () => {
    const title = draftName.trim();
    if (busy || !canWrite || !validFilename(title)) return;
    setBusy(true);
    setError("");
    try {
      await create("docs", isWorkspaceDraft("docs/" + title) ? title : title + ".md", "", false);
      setDraftName("");
      setNewDraft(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : gt`Could not create the draft.`);
    }
    setBusy(false);
  };

  const importFile = async (file: globalThis.File, bucket: Bucket) => {
    if (busy || !canWrite) return;
    if (!validFilename(file.name) || file.size > PROJECT_FILE_IMPORT_MAX_BYTES) {
      setError(gt`Choose a file with a regular filename and a size of 16 MiB or less.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await readFileAsDataUrl(file);
      await create(bucket, file.name, data.slice(data.indexOf(",") + 1), true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : gt`Could not import the file.`);
    }
    setBusy(false);
  };
  const moveFile = async (path: string, destination: Bucket) => {
    if (busy || !canWrite) return;
    if (getUnsavedProjectFileQueryData(props.environmentId, props.cwd, path)) {
      setError(gt`Wait for the draft to save before moving it.`);
      return;
    }
    setBusy(true);
    setError("");
    const result = await move({
      environmentId: props.environmentId,
      input: {
        cwd: props.cwd,
        relativePath: path,
        destination,
      },
    });
    if (result._tag === "Failure") {
      setError(
        thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
          gt`Could not move the file.`,
      );
    } else {
      props.onClosePath(path);
      select(result.value.relativePath);
      setListingVersion((v) => v + 1);
    }
    setBusy(false);
  };
  const label = {
    docs: gt`Drafts`,
    sources: props.journalism ? gt`Sources` : gt`Context`,
    artifacts: gt`Artifacts`,
  };
  const importLabels = {
    docs: gt`Import into Drafts`,
    sources: props.journalism ? gt`Import into Sources` : gt`Import into Context`,
    artifacts: gt`Import into Artifacts`,
  };
  const moveLabels = {
    docs: gt`Move to Drafts`,
    sources: props.journalism ? gt`Move to Sources` : gt`Move to Context`,
    artifacts: gt`Move to Artifacts`,
  };
  const folderToggle = (
    <Button
      size="icon-sm"
      variant="ghost"
      onClick={() => showFolder(!folderVisible)}
      aria-expanded={folderVisible}
      aria-label={gt`Toggle project folders`}
    >
      <PanelLeft />
    </Button>
  );
  const splitToggle = draftPath && (
    <Button
      size="icon-xs"
      aria-label={gt`Split view`}
      title={gt`Split view`}
      variant={split ? "outline" : "ghost"}
      aria-pressed={split}
      onClick={() => {
        setChoosingReference(null);
        if (browserOpen) setBrowserSplit(!split);
        else props.onToggleSplit();
      }}
    >
      <Columns2 />
    </Button>
  );
  const refreshButton = (
    <Button
      size="icon-xs"
      variant="ghost"
      title={gt`Refresh project files`}
      aria-label={gt`Refresh project files`}
      onClick={() => refreshPreview((v) => v + 1)}
    >
      <RefreshCw />
    </Button>
  );
  return (
    <section
      ref={(node) => {
        if (!node) return;
        const measure = () => setPaneWidth(node.clientWidth);
        measure();
        return observeResize(node, measure);
      }}
      aria-label={gt`Project files`}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background @container"
    >
      <div className="relative flex min-h-0 flex-1">
        <nav
          aria-label={gt`Project folders`}
          hidden={!folderVisible}
          style={
            drawer
              ? undefined
              : ({ "--resizable-width": navigatorPanel.width + "px" } as CSSProperties)
          }
          className={cn(
            "flex min-h-0 shrink-0 flex-col overflow-hidden border-r bg-muted/45",
            drawer
              ? "absolute inset-y-0 left-0 z-10 w-[min(85%,17rem)] bg-background shadow-lg"
              : "relative w-(--resizable-width)",
          )}
        >
          {!drawer && (
            <WorkspaceColumnResize
              panel={navigatorPanel}
              edge="right"
              min={192}
              max={navigatorMax}
              label={gt`Resize project folders`}
            />
          )}
          {drawer && (
            <header className="flex h-9 shrink-0 items-center justify-between border-b px-2">
              <span className="text-xs font-semibold">{gt`Project files`}</span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Close`}
                onClick={() => showFolder(false)}
              >
                <X />
              </Button>
            </header>
          )}
          <input
            hidden
            type="file"
            ref={importInput}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importFile(file, importBucket.current);
            }}
          />
          <div className="min-h-0 flex-1 overflow-auto">
            {!root.data && !root.error && (
              <p className="p-3 text-xs text-muted-foreground">
                <T>Loading…</T>
              </p>
            )}
            {rootData &&
              directories.map((path) => (
                <WorkspaceFileBucket
                  key={path}
                  bucket={path}
                  label={label[path]}
                  root={rootData.entries}
                  rootTruncated={rootData.truncated}
                  environmentId={props.environmentId}
                  cwd={props.cwd}
                  selected={selected}
                  revealDirectory={tabs.revealDirectory}
                  revision={treeRevision}
                  onSelect={select}
                  importLabel={importLabels[path]}
                  onCreated={(created) => {
                    select(created);
                    setListingVersion((v) => v + 1);
                  }}
                  canWrite={canWrite}
                  busy={busy}
                  onNewDraft={() => {
                    setNewDraft(!newDraft);
                    setError("");
                  }}
                  onImport={() => {
                    importBucket.current = path;
                    importInput.current?.click();
                  }}
                >
                  {path === "docs" && newDraft && (
                    <form
                      className="mb-2 space-y-2 px-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveDraft();
                      }}
                    >
                      <Input
                        autoFocus
                        size="sm"
                        aria-label={gt`Draft name`}
                        placeholder={gt`Draft name`}
                        value={draftName}
                        onChange={(event) => setDraftName(event.currentTarget.value)}
                        maxLength={230}
                      />
                      <div className="flex gap-1">
                        <Button
                          disabled={busy || !validFilename(draftName.trim())}
                          size="xs"
                          type="submit"
                        >
                          <T>Create draft</T>
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          type="button"
                          onClick={() => setNewDraft(false)}
                        >
                          <T>Cancel</T>
                        </Button>
                      </div>
                    </form>
                  )}
                </WorkspaceFileBucket>
              ))}
            {root.error && (
              <p role="alert" className="px-2 text-xs text-destructive">
                {root.error}
              </p>
            )}
          </div>
          {props.navigatorFooter && (
            <div className="shrink-0 overflow-auto border-t px-3 [&_section]:my-0">
              {props.navigatorFooter}
            </div>
          )}
          {canOpenFolder && host?.serverConfig?.availableEditors.includes("file-manager") && (
            <div className="shrink-0 border-t px-2 py-1">
              <Button
                size="sm"
                variant="ghost"
                title={props.cwd}
                onClick={() =>
                  void openFolder({
                    environmentId: props.environmentId,
                    input: { cwd: props.cwd, editor: "file-manager" },
                  })
                }
              >
                <FolderOpen /> {gt`Open in ${{ fileManager: fileManagerName }}`}
              </Button>
            </div>
          )}
        </nav>
        {drawer && folderVisible && (
          <button
            type="button"
            aria-label={gt`Close`}
            onClick={() => showFolder(false)}
            className="absolute inset-0 z-[9] bg-black/10"
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {error && (
            <p role="alert" className="border-b px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex h-10 min-w-0 shrink-0 items-stretch border-b bg-background">
            <div className="flex items-center px-0.5">{folderToggle}</div>
            <div
              role="tablist"
              aria-label={gt`Project files`}
              className="flex min-w-0 flex-1 overflow-x-auto"
            >
              {openPaths.map((path) => {
                const title = workspaceWebPageIdentity(path)?.title ?? workspaceDocumentTitle(path);
                const TabIcon = projectTabIcon(path);
                const showing = browserOpen ? split && path === draftPath : selected === path;
                return (
                  <div
                    key={path}
                    className={cn(
                      "flex min-w-16 max-w-44 shrink items-center border-b-2 border-b-transparent text-muted-foreground",
                      showing && "border-b-primary text-foreground",
                    )}
                  >
                    <SharedTooltipTrigger
                      label={title}
                      variant="path"
                      render={
                        <button
                          type="button"
                          role="tab"
                          aria-selected={showing}
                          tabIndex={selected === path ? 0 : -1}
                          onKeyDown={(event) => {
                            const index = openPaths.indexOf(path);
                            const last = openPaths.length - 1;
                            const destinations: Record<string, number> = {
                              ArrowRight: (index + 1) % openPaths.length,
                              ArrowLeft: (index + last) % openPaths.length,
                              Home: 0,
                              End: last,
                            };
                            const next = destinations[event.key];
                            const pathToOpen = next === undefined ? undefined : openPaths[next];
                            if (next === undefined || !pathToOpen) return;
                            event.preventDefault();
                            select(pathToOpen);
                            const buttons = event.currentTarget
                              .closest('[role="tablist"]')
                              ?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                            buttons?.item(next)?.focus();
                          }}
                          className="flex h-full min-w-0 items-center gap-1.5 ps-2 pe-1 text-xs"
                          onClick={() => select(path)}
                        />
                      }
                    >
                      <TabIcon aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">{title}</span>
                    </SharedTooltipTrigger>
                    <button
                      type="button"
                      aria-label={gt`Close`}
                      className="me-1 shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent"
                      onClick={() => props.onClosePath(path)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex shrink-0 items-center gap-1 border-l px-1">
              {props.browser && <div className="flex items-center" ref={props.browser.setButton} />}
              {splitToggle}
              {refreshButton}
            </div>
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col @container/stage">
            <div
              className={cn(
                "grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]",
                split &&
                  "grid-rows-2 @min-[40rem]/stage:grid-cols-2 @min-[40rem]/stage:grid-rows-1",
              )}
            >
              {openPaths.map((path) => (
                <div
                  key={path}
                  role="tabpanel"
                  aria-label={workspaceWebPageIdentity(path)?.title ?? workspaceDocumentTitle(path)}
                  onFocusCapture={() => activatePane(path)}
                  onPointerDownCapture={() => activatePane(path)}
                  hidden={
                    browserOpen
                      ? !split || path !== draftPath
                      : split
                        ? path !== draftPath && (path !== referencePath || chooserVisible)
                        : path !== selected
                  }
                  className={cn(
                    "min-h-0 min-w-0 overflow-hidden",
                    split && (path === draftPath ? "col-start-1 row-start-1" : referenceColumn),
                  )}
                >
                  <div className="flex h-full min-h-0 flex-col">
                    <Suspense
                      fallback={
                        <p className="p-4 text-sm">
                          <T>Opening file…</T>
                        </p>
                      }
                    >
                      <FileStage
                        environmentId={props.environmentId}
                        cwd={props.cwd}
                        path={path}
                        activeDraft={props.writing && selected === path}
                        revealLine={tabs.lines[path]?.line ?? null}
                        revealRequestId={tabs.lines[path]?.requestId ?? 0}
                        revision={revision}
                        canWrite={canWrite && !busy}
                        headerAction={
                          split &&
                          path === referencePath && (
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={gt`Choose source`}
                              title={gt`Choose source`}
                              onClick={() => setChoosingReference(path)}
                            >
                              <BookOpen />
                            </Button>
                          )
                        }
                        onMove={(destination) => moveFile(path, destination)}
                        moveLabels={moveLabels}
                      />
                    </Suspense>
                  </div>
                </div>
              ))}
              {props.browser && (
                <div
                  ref={props.browser.setPanel}
                  role="region"
                  aria-label={gt`Browser`}
                  hidden={!browserOpen}
                  className={cn(
                    "flex min-h-0 min-w-0 flex-col overflow-hidden",
                    split && referenceColumn,
                  )}
                />
              )}
              {chooserVisible && (
                <section
                  aria-label={gt`Choose source`}
                  className="col-start-1 row-start-2 flex min-h-0 flex-col overflow-auto border-t @min-[40rem]/stage:col-start-2 @min-[40rem]/stage:row-start-1 @min-[40rem]/stage:border-t-0 @min-[40rem]/stage:border-l"
                >
                  <header className="flex h-10 shrink-0 items-center justify-between border-b px-3">
                    <h3 className="text-sm font-medium">{gt`Choose source`}</h3>
                    {referencePath && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt`Cancel`}
                        onClick={() => setChoosingReference(null)}
                      >
                        <X />
                      </Button>
                    )}
                  </header>
                  {rootData &&
                    directories
                      .filter((bucket) => bucket !== "docs")
                      .map((bucket) => (
                        <WorkspaceFileBucket
                          key={bucket}
                          bucket={bucket}
                          label={label[bucket]}
                          root={rootData.entries}
                          rootTruncated={rootData.truncated}
                          environmentId={props.environmentId}
                          cwd={props.cwd}
                          selected={referencePath}
                          revealDirectory={null}
                          revision={treeRevision}
                          onSelect={select}
                          canWrite={false}
                          busy={false}
                        />
                      ))}
                  {root.error && (
                    <p role="alert" className="p-3 text-xs text-destructive">
                      {root.error}
                    </p>
                  )}
                  {!rootData && !root.error && (
                    <p className="p-3 text-xs text-muted-foreground">
                      <T>Loading…</T>
                    </p>
                  )}
                </section>
              )}
              {!selected && !browserOpen && (
                <div className="m-auto max-w-sm px-5 py-8 text-center">
                  <FilePenLine className="mx-auto mb-3 size-6 text-muted-foreground" />
                  <h3 className="text-base font-semibold">
                    <T>Project files</T>
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    <T>Choose a file or start a draft.</T>
                  </p>
                  {canWrite && (
                    <div className="mt-4">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          showFolder(true);
                          setNewDraft(true);
                        }}
                      >
                        <Plus />
                        <T>New draft</T>
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
