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
  FolderOpen,
  Plus,
  X,
  RefreshCw,
} from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import {
  getUnsavedProjectFileQueryData,
  useProjectEntriesQuery,
} from "~/components/files/projectFilesQueryState";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { readFileAsDataUrl } from "~/lib/imageCompression";
import { cn, getLocalFileManagerName } from "~/lib/utils";
import { useEnvironment } from "~/state/environments";
import { shellEnvironment } from "~/state/shell";
import { useLiveRefresh, LIVE_REFRESH_MIN_INTERVAL_MS } from "~/hooks/useLiveRefresh";
import { isWorkspaceDraft, workspaceDocumentTitle } from "./workspaceDraftIdentity";
import type { WorkspaceFileTabs } from "./workspaceOrganization";
import { WorkspaceFileBucket } from "./WorkspaceFileTree";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

const FileStage = lazy(() => import("./WorkspaceFileStage"));
const directories = ["docs", "sources", "artifacts"] as const;
type Bucket = (typeof directories)[number];

interface Location {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
}
function validFilename(name: string) {
  return !!name.trim() && !name.startsWith(".") && !/[/\\\p{Cc}]/u.test(name) && name.length < 240;
}

export function WorkspaceProjectFiles(
  props: Location & {
    readonly projectName: string;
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
  const { selectedPath: selected, split, draftPath, referencePath, openPaths } = tabs;
  const browsingFolders = useState(true);
  const writingFolders = useState(false);
  const [folderVisible, showFolder] = props.writing ? writingFolders : browsingFolders;
  const [choosingReference, setChoosingReference] = useState<string | null>(null);
  const chooserVisible = split && (!referencePath || choosingReference === referencePath);
  const select = (path: string | null) => {
    setChoosingReference(null);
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
      <FolderOpen />
    </Button>
  );
  const splitToggle = draftPath && (
    <Button
      size="sm"
      variant={split ? "outline" : "ghost"}
      aria-pressed={split}
      onClick={() => {
        setChoosingReference(null);
        props.onToggleSplit();
      }}
    >
      <Columns2 />
      {gt`Split view`}
    </Button>
  );
  const refreshButton = (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={gt`Refresh project files`}
      onClick={() => refreshPreview((v) => v + 1)}
    >
      <RefreshCw />
    </Button>
  );
  return (
    <section
      aria-label={gt`Project files`}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background @container"
    >
      {!props.writing && (
        <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
          {folderToggle}
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{props.projectName}</h2>
          {splitToggle}
          {refreshButton}
        </header>
      )}
      <div className="flex min-h-0 flex-1 flex-col @min-[32rem]:flex-row">
        {folderVisible && (
          <nav
            aria-label={gt`Project folders`}
            className="flex max-h-[38%] shrink-0 flex-col overflow-hidden border-b bg-muted/30 @min-[32rem]:max-h-none @min-[32rem]:w-52 @min-[32rem]:border-r @min-[32rem]:border-b-0 @min-[44rem]:w-60 @min-[58rem]:w-70"
          >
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
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {error && (
            <p role="alert" className="border-b px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          {!!openPaths.length && (
            <div className="flex min-w-0 shrink-0 items-stretch border-b bg-muted/20">
              {props.writing && (
                <div className="flex items-center border-r px-1">{folderToggle}</div>
              )}
              <div
                role="tablist"
                aria-label={gt`Project files`}
                className="flex min-w-0 flex-1 gap-px overflow-x-auto"
              >
                {openPaths.map((path) => (
                  <div
                    key={path}
                    className={cn(
                      "flex min-w-0 shrink-0 items-center border-r border-b-2 border-b-transparent",
                      selected === path && "border-b-primary bg-background",
                    )}
                  >
                    <SharedTooltipTrigger
                      label={isWorkspaceDraft(path) ? workspaceDocumentTitle(path) : path}
                      variant="path"
                      render={
                        <button
                          type="button"
                          role="tab"
                          aria-selected={selected === path}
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
                          className="flex max-w-44 items-center gap-1.5 px-3 py-2 text-sm"
                          onClick={() => select(path)}
                        />
                      }
                    >
                      {isWorkspaceDraft(path) && (
                        <Feather aria-hidden className="size-3.5 shrink-0" />
                      )}
                      <span className="truncate">{workspaceDocumentTitle(path)}</span>
                    </SharedTooltipTrigger>
                    <button
                      type="button"
                      aria-label={gt`Close`}
                      className="mr-1 rounded p-1 text-muted-foreground hover:bg-accent"
                      onClick={() => props.onClosePath(path)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              {props.writing && (
                <div className="flex shrink-0 items-center gap-1 border-l px-1">
                  {splitToggle}
                  {refreshButton}
                </div>
              )}
            </div>
          )}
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
                  aria-label={workspaceDocumentTitle(path)}
                  onFocusCapture={() => activatePane(path)}
                  onPointerDownCapture={() => activatePane(path)}
                  hidden={
                    split
                      ? path !== draftPath && (path !== referencePath || chooserVisible)
                      : path !== selected
                  }
                  className={cn(
                    "min-h-0 min-w-0 overflow-hidden",
                    split &&
                      (path === draftPath
                        ? "col-start-1 row-start-1"
                        : "col-start-1 row-start-2 border-t @min-[40rem]/stage:col-start-2 @min-[40rem]/stage:row-start-1 @min-[40rem]/stage:border-t-0 @min-[40rem]/stage:border-l"),
                  )}
                >
                  <div className="flex h-full min-h-0 flex-col">
                    {split && path === referencePath && (
                      <div className="flex h-8 shrink-0 justify-end border-b px-1">
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => setChoosingReference(path)}
                        >
                          <BookOpen /> {gt`Choose source`}
                        </Button>
                      </div>
                    )}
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
                        onMove={(destination) => moveFile(path, destination)}
                        moveLabels={moveLabels}
                      />
                    </Suspense>
                  </div>
                </div>
              ))}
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
              {!selected && (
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
