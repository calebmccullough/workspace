import { projectFileBucket, type EnvironmentId, type ProjectEntry } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronDown,
  ChevronRight,
  Feather,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  Plus,
  Upload,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useProjectEntriesQuery } from "~/components/files/projectFilesQueryState";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Button } from "~/components/ui/button";
import { isWorkspaceDraft, workspaceDocumentTitle } from "./workspaceDraftIdentity";
import { cn } from "~/lib/utils";

interface TreeProps {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly revision: string;
  readonly selected: string | null;
  readonly revealDirectory: string | null;
  readonly onSelect: (path: string) => void;
}

type Bucket = "docs" | "sources" | "artifacts";

const filename = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
function compareEntries(a: ProjectEntry, b: ProjectEntry) {
  if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
  return collator.compare(filename(a.path), filename(b.path)) || collator.compare(a.path, b.path);
}

function fileIcon(name: string) {
  if (/\.(csv|tsv|xlsx?|ods)$/i.test(name)) return FileSpreadsheet;
  if (/\.(md|markdown|txt|docx?|odt|pdf|rtf)$/i.test(name)) return FileText;
  if (/\.(png|jpe?g|webp|gif|svg|avif|tiff?)$/i.test(name)) return FileImage;
  return File;
}

function revealRow(node: HTMLButtonElement | null) {
  node?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function Entries(props: TreeProps & { entries: ReadonlyArray<ProjectEntry>; truncated: boolean }) {
  const gt = useGT();
  const [toggles, setToggles] = useState<Record<string, { open: boolean; target: string | null }>>(
    {},
  );
  const target = props.revealDirectory ?? props.selected;
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { path, kind } of props.entries) {
    const name = kind === "directory" ? filename(path) : workspaceDocumentTitle(path);
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  return (
    <ul className="min-w-0 space-y-0.5">
      {props.entries.map((entry) => {
        const { path } = entry;
        const folder = entry.kind === "directory";
        const draft = !folder && isWorkspaceDraft(path);
        const name = folder ? filename(path) : workspaceDocumentTitle(path);
        const label = draft ? path.slice(0, path.lastIndexOf("/") + 1) + name : path;
        const reveal = !!target && (target === path || target.startsWith(path + "/"));
        const toggle = toggles[path];
        const open = reveal ? (toggle?.target === target ? toggle.open : true) : !!toggle?.open;
        const active = folder ? props.revealDirectory === path : props.selected === path;
        const Icon = folder ? Folder : draft ? Feather : fileIcon(name);
        return (
          <li key={path}>
            <SharedTooltipTrigger
              label={label}
              variant="path"
              render={
                <button
                  type="button"
                  ref={active ? revealRow : undefined}
                  aria-label={label}
                  aria-expanded={folder ? open : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-ring",
                    active && "bg-accent font-medium text-accent-foreground",
                  )}
                  onClick={() =>
                    folder
                      ? setToggles((prev) => ({ ...prev, [path]: { open: !open, target } }))
                      : props.onSelect(path)
                  }
                />
              }
            >
              {folder &&
                (open ? (
                  <ChevronDown size={12} className="shrink-0" />
                ) : (
                  <ChevronRight size={12} className="shrink-0" />
                ))}
              <Icon
                size={15}
                className={cn("shrink-0 text-muted-foreground", active && "text-primary")}
              />
              <span className="min-w-0">
                <span className="block truncate">{name}</span>
                {duplicates.has(name) && (
                  <span className="block truncate text-xs text-muted-foreground">{label}</span>
                )}
              </span>
            </SharedTooltipTrigger>
            {folder && open && (
              <div className="ml-3 border-l pl-1">
                <Directory {...props} path={path} />
              </div>
            )}
          </li>
        );
      })}
      {props.truncated && (
        <li className="px-2 text-xs text-muted-foreground">{gt`Folder listing is truncated.`}</li>
      )}
    </ul>
  );
}

function Directory(props: TreeProps & { path: string }) {
  const query = useProjectEntriesQuery(
    props.environmentId,
    props.cwd,
    props.path,
    props.revision,
    useMessages(),
    { workspaceFiles: true },
  );
  if (query.error)
    return (
      <p role="alert" className="px-2 text-xs text-destructive">
        {query.error}
      </p>
    );
  if (!query.data)
    return (
      <p className="px-2 text-xs text-muted-foreground">
        <T>Loading…</T>
      </p>
    );
  const entries = query.data.entries
    .filter((entry) => projectFileBucket(entry.path) !== null)
    .sort(compareEntries);
  if (!entries.length)
    return (
      <p className="px-2 py-1 text-xs text-muted-foreground">
        <T>No files yet</T>
      </p>
    );
  return <Entries {...props} entries={entries} truncated={query.data.truncated} />;
}

export function WorkspaceFileBucket(
  props: TreeProps & {
    bucket: Bucket;
    label: string;
    root: ReadonlyArray<ProjectEntry>;
    rootTruncated: boolean;
    canWrite: boolean;
    busy: boolean;
    importLabel?: string;
    onImport?: () => void;
    onNewDraft?: () => void;
    children?: ReactNode;
  },
) {
  const gt = useGT();
  const exists = props.root.some(
    (entry) => entry.path === props.bucket && entry.kind === "directory",
  );
  const query = useProjectEntriesQuery(
    props.environmentId,
    props.cwd,
    props.bucket,
    props.revision,
    useMessages(),
    { workspaceFiles: true, enabled: exists },
  );
  const extras =
    props.bucket === "sources"
      ? props.root.filter((entry) => projectFileBucket(entry.path) === "sources")
      : [];
  const entries = [...(exists ? (query.data?.entries ?? []) : []), ...extras]
    .filter((entry) => projectFileBucket(entry.path) !== null)
    .sort(compareEntries);
  const loading = exists && !query.data && !query.error;
  return (
    <section
      aria-label={props.label}
      className="border-b border-border/70 px-2 py-2 last:border-b-0"
    >
      <header className="flex h-8 items-center gap-1.5 px-1">
        <h3 className="text-sm font-semibold">{props.label}</h3>
        {!!entries.length && (
          <span className="rounded bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
            {entries.length}
          </span>
        )}
        <div className="grow" />
        {props.canWrite && props.bucket === "docs" && props.onNewDraft && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`New draft`}
            disabled={props.busy}
            onClick={props.onNewDraft}
          >
            <Plus />
          </Button>
        )}
        {props.canWrite && props.onImport && props.importLabel && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={props.importLabel}
            disabled={props.busy}
            onClick={props.onImport}
          >
            <Upload />
          </Button>
        )}
      </header>
      {props.children}
      {query.error && exists && (
        <p role="alert" className="px-1 text-xs text-destructive">
          {query.error}
        </p>
      )}
      {loading && (
        <p className="px-1 text-xs text-muted-foreground">
          <T>Loading…</T>
        </p>
      )}
      {!entries.length && !loading && !(exists && query.error) && (
        <p className="px-1 py-1 text-xs text-muted-foreground">
          <T>No files yet</T>
        </p>
      )}
      <Entries
        {...props}
        entries={entries}
        truncated={!!query.data?.truncated || (props.bucket === "sources" && props.rootTruncated)}
      />
    </section>
  );
}
