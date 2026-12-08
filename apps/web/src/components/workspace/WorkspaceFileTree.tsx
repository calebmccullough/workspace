import { projectFileBucket, type ProjectEntry } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { Plus, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { useProjectEntriesQuery } from "~/components/files/projectFilesQueryState";
import { Button } from "~/components/ui/button";
import WorkspaceContextList from "./WorkspaceContextList";
import { compareEntries, Entries, type TreeProps } from "./WorkspaceDirectory";

type Bucket = "docs" | "sources" | "artifacts";
export type WorkspaceBucketProps = TreeProps & {
  bucket: Bucket;
  label: string;
  root: ReadonlyArray<ProjectEntry>;
  rootTruncated: boolean;
  canWrite: boolean;
  busy: boolean;
  importLabel?: string;
  onImport?: () => void;
  onNewDraft?: () => void;
  onCreated?: (path: string) => void;
  children?: ReactNode;
};

export function WorkspaceFileBucket(props: WorkspaceBucketProps) {
  if (props.bucket === "sources") return <WorkspaceContextList {...props} />;
  return <WorkspaceFolderBucket {...props} />;
}
function WorkspaceFolderBucket(props: WorkspaceBucketProps) {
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
  const entries = [...(exists ? (query.data?.entries ?? []) : [])]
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
            size="xs"
            variant="ghost"
            aria-label={gt`New draft`}
            disabled={props.busy}
            onClick={props.onNewDraft}
          >
            <Plus /> <T>New draft</T>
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
      <Entries {...props} entries={entries} truncated={!!query.data?.truncated} />
    </section>
  );
}
