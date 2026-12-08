import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemWriteScope,
  PROJECT_FILE_IMPORT_MAX_BYTES,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronDown,
  ChevronRight,
  File,
  FilePenLine,
  FolderOpen,
  Plus,
  RefreshCw,
  Upload,
} from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import {
  getUnsavedProjectFileQueryData,
  useProjectEntriesQuery,
} from "~/components/files/projectFilesQueryState";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { readFileAsDataUrl } from "~/lib/imageCompression";
import { cn } from "~/lib/utils";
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
interface TreeProps extends Location {
  readonly selected: string | null;
  readonly onSelect: (path: string) => void;
  readonly revision: string;
}

function Directory(props: TreeProps & { path: string }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState<string[]>([]);
  const query = useProjectEntriesQuery(
    props.environmentId,
    props.cwd,
    props.path,
    props.revision,
    useMessages(),
  );
  if (query.error) return <p className="px-2 text-xs text-destructive">{query.error}</p>;
  if (!query.data)
    return (
      <p className="px-2 text-xs text-muted-foreground">
        <T>Loading…</T>
      </p>
    );
  const entries = query.data.entries.filter(
    (entry) => !entry.path.split("/").at(-1)?.startsWith("."),
  );
  return entries.length > 0 ? (
    <ul className="min-w-0 space-y-px">
      {entries.map((entry) => {
        const folder = entry.kind === "directory";
        const open = expanded.includes(entry.path);
        const name = entry.path.split("/").at(-1);
        return (
          <li key={entry.path}>
            <button
              type="button"
              aria-label={entry.path}
              aria-expanded={folder ? open : undefined}
              aria-current={!folder && props.selected === entry.path ? "page" : undefined}
              className={cn(
                "flex min-h-8 w-full min-w-0 items-center gap-2 rounded px-2 text-left text-sm hover:bg-accent focus-visible:outline-ring",
                props.selected === entry.path && "bg-accent font-medium text-accent-foreground",
              )}
              onClick={() =>
                folder
                  ? setExpanded(
                      open
                        ? expanded.filter((path) => path !== entry.path)
                        : [...expanded, entry.path],
                    )
                  : props.onSelect(entry.path)
              }
            >
              {folder ? (
                open ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )
              ) : (
                <File size={14} className="shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">{name}</span>
            </button>
            {folder && open && (
              <div className="ml-3 border-l pl-1">
                <Directory {...props} path={entry.path} />
              </div>
            )}
          </li>
        );
      })}
      {query.data.truncated && (
        <li className="px-2 text-xs text-muted-foreground">{gt`Folder listing is truncated.`}</li>
      )}
    </ul>
  ) : (
    <p className="px-2 py-1 text-xs text-muted-foreground">
      <T>No files yet</T>
    </p>
  );
}

function validFilename(name: string) {
  return !!name.trim() && !name.startsWith(".") && !/[/\\\p{Cc}]/u.test(name) && name.length < 240;
}

export function WorkspaceProjectFiles(
  props: Location & {
    readonly projectName: string;
    readonly journalism?: boolean;
    readonly revision?: string | null;
  },
) {
  const gt = useGT();
  const messages = useMessages();
  const [selected, select] = useState<string | null>(null);
  const [folderVisible, showFolder] = useState(true);
  const [counter, bump] = useState(0);
  const revision = JSON.stringify([props.revision, counter]);
  const root = useProjectEntriesQuery(props.environmentId, props.cwd, "", revision, messages);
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
    bump((n) => n + 1);
  };

  const saveDraft = async () => {
    const title = draftName.trim();
    if (busy || !canWrite || !validFilename(title)) return;
    setBusy(true);
    setError("");
    try {
      await create("docs", /\.md$/i.test(title) ? title : title + ".md", "", false);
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
  const moveSelected = async (destination: Bucket) => {
    if (!selected || busy || !canWrite) return;
    if (getUnsavedProjectFileQueryData(props.environmentId, props.cwd, selected)) {
      setError(gt`Wait for the draft to save before moving it.`);
      return;
    }
    setBusy(true);
    setError("");
    const result = await move({
      environmentId: props.environmentId,
      input: {
        cwd: props.cwd,
        relativePath: selected,
        destination,
      },
    });
    if (result._tag === "Failure") {
      setError(
        thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
          gt`Could not move the file.`,
      );
    } else {
      select(result.value.relativePath);
      bump((n) => n + 1);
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
  return (
    <section
      aria-label={gt`Project files`}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background @container"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={() => showFolder(!folderVisible)}
          aria-expanded={folderVisible}
          aria-label={gt`Toggle project folders`}
        >
          <FolderOpen />
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{props.projectName}</h2>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Refresh project files`}
          onClick={() => bump((n) => n + 1)}
        >
          <RefreshCw />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col @min-[32rem]:flex-row">
        {folderVisible && (
          <nav
            aria-label={gt`Project folders`}
            className="max-h-[38%] shrink-0 overflow-y-auto border-b bg-muted/30 p-2 @min-[32rem]:max-h-none @min-[32rem]:w-42 @min-[32rem]:border-r @min-[32rem]:border-b-0 @min-[44rem]:w-52"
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
            {directories.map((path) => (
              <section key={path} className="mb-3">
                <header className="flex h-8 items-center px-2">
                  <h3 className="grow text-xs font-semibold text-muted-foreground">
                    {label[path]}
                  </h3>
                  {path === "docs" && canWrite && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt`New draft`}
                      disabled={busy}
                      onClick={() => {
                        setNewDraft(!newDraft);
                        setError("");
                      }}
                    >
                      <Plus />
                    </Button>
                  )}
                  {canWrite && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy}
                      aria-label={importLabels[path]}
                      onClick={() => {
                        importBucket.current = path;
                        importInput.current?.click();
                      }}
                    >
                      <Upload />
                    </Button>
                  )}
                </header>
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
                {root.data?.entries.some(
                  (entry) => entry.path === path && entry.kind === "directory",
                ) ? (
                  <Directory
                    {...props}
                    selected={selected}
                    onSelect={select}
                    path={path}
                    revision={revision}
                  />
                ) : (
                  root.data && (
                    <p className="px-2 py-1 text-xs text-muted-foreground">
                      <T>No files yet</T>
                    </p>
                  )
                )}
              </section>
            ))}
            {root.error && (
              <p role="alert" className="px-2 text-xs text-destructive">
                {root.error}
              </p>
            )}
          </nav>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {error && (
            <p role="alert" className="border-b px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          {selected ? (
            <Suspense
              fallback={
                <p className="p-4 text-sm">
                  <T>Opening file…</T>
                </p>
              }
            >
              <FileStage
                key={selected}
                environmentId={props.environmentId}
                cwd={props.cwd}
                path={selected}
                revision={revision}
                canWrite={canWrite && !busy}
                onMove={moveSelected}
                moveLabels={moveLabels}
              />
            </Suspense>
          ) : (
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
    </section>
  );
}
