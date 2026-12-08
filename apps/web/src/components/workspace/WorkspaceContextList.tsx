import { projectFileBucket } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";
import {
  ArrowDownAZ,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronRight,
  File,
  FileImage,
  FileText,
  Film,
  Globe2,
  Plus,
  Upload,
} from "lucide-react";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "~/components/ui/menu";
import { useProjectEntriesQuery } from "~/components/files/projectFilesQueryState";
import { cn } from "~/lib/utils";
import { ContextTopicMenu, useContextTopics } from "./WorkspaceContextTopics";
import WorkspaceAddWebPage from "./WorkspaceAddWebPage";
import { Entries, WorkspaceDirectory } from "./WorkspaceDirectory";
import type { WorkspaceBucketProps } from "./WorkspaceFileTree";
import {
  contextGroupColor,
  contextListing,
  contextTypes,
  type ContextArrangement,
  type ContextGroup,
  type ContextType,
} from "./workspaceContextModel";

const icons = {
  web: Globe2,
  data: ChartNoAxesColumn,
  document: FileText,
  image: FileImage,
  media: Film,
  other: File,
};
const emptyEntries = [] as const;

export default function WorkspaceContextList(props: WorkspaceBucketProps) {
  const gt = useGT();
  const messages = useMessages();
  const query = useProjectEntriesQuery(
    props.environmentId,
    props.cwd,
    "",
    props.revision,
    messages,
    { workspaceContext: true },
  );
  const topics = useContextTopics(props.environmentId, props.cwd, props.revision);
  const [arrangement, setArrangement] = useState<ContextArrangement>("folder");
  const [filter, setFilter] = useState<ContextType | null>(null);
  const [adding, setAdding] = useState(false);
  const [browseFolders, setBrowseFolders] = useState(false);
  const target = props.revealDirectory ?? props.selected;
  const [toggles, setToggles] = useState<
    Record<string, { closed: boolean; target: string | null }>
  >({});
  const entries = query.data?.entries ?? emptyEntries;
  const { root, counts, total } = contextListing(entries, topics.byPath, arrangement, filter);
  const typeLabel = {
    web: gt`Web pages`,
    data: gt`Data`,
    document: gt`Documents`,
    image: gt`Images`,
    media: gt`Media`,
    other: gt`Other files`,
  };
  const writable = props.canWrite && !!props.onCreated;

  function rows(g: ContextGroup, inheritedColor: string) {
    return (
      <>
        {g.items.map((item) => {
          const Icon = icons[item.type];
          const active = item.path === props.selected;
          const subtitle =
            item.domain ?? (item.extension ? gt`${{ extension: item.extension }} file` : gt`File`);
          return (
            <div
              key={item.path}
              className={cn(
                "group/context-row flex items-center gap-0.5 rounded-md px-1 hover:bg-accent",
                active && "bg-primary/10 text-accent-foreground",
              )}
            >
              <SharedTooltipTrigger
                label={item.title + " · " + item.path}
                variant="path"
                render={
                  <button
                    type="button"
                    aria-label={item.path}
                    aria-current={active ? "page" : undefined}
                    onClick={() => props.onSelect(item.path)}
                    className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded py-1.5 ps-1 text-start focus-visible:outline-ring"
                  />
                }
              >
                <span
                  className="grid size-6 shrink-0 place-items-center rounded-md"
                  style={{
                    color: inheritedColor,
                    backgroundColor: "color-mix(in srgb, " + inheritedColor + " 10%, transparent)",
                  }}
                >
                  <Icon size={14} />
                </span>
                <span className="min-w-0 grow">
                  <span className="block truncate text-sm font-medium leading-4">{item.title}</span>
                  <span className="block truncate text-xs leading-4 text-muted-foreground">
                    {subtitle}
                  </span>
                </span>
              </SharedTooltipTrigger>
              {writable && <ContextTopicMenu path={item.path} topics={topics} />}
            </div>
          );
        })}
        {g.folders.map((f) => {
          const topic = f.id.startsWith("topic:");
          const type = f.id.startsWith("type:");
          const toggle = toggles[f.id];
          const reveal =
            target &&
            (f.id === target ||
              target.startsWith(f.id + "/") ||
              (topic && "topic:" + topics.byPath[target] === f.id));
          const open =
            reveal && toggle?.target !== target
              ? true
              : toggle
                ? !toggle.closed
                : !f.browseOnly && f.count <= 200;
          const color = contextGroupColor(f.id);
          return (
            <div
              key={f.id}
              className={cn("min-w-0 border-t border-border/65 pt-1", g.id && "ms-2")}
            >
              <button
                type="button"
                aria-label={topic || type ? undefined : f.id}
                aria-expanded={open}
                aria-current={props.revealDirectory === f.id ? "page" : undefined}
                onClick={() => setToggles((old) => ({ ...old, [f.id]: { closed: open, target } }))}
                className="flex h-8 w-full min-w-0 items-center gap-1.5 rounded px-1 text-start text-xs font-semibold hover:bg-accent"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-xs"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate">
                  {type ? typeLabel[f.title as ContextType] : f.title}
                </span>
                {!f.browseOnly && <span className="shrink-0 text-muted-foreground">{f.count}</span>}
                {open ? (
                  <ChevronDown className="ms-auto size-3 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="ms-auto size-3 shrink-0 text-muted-foreground" />
                )}
              </button>
              {open &&
                (f.browseOnly ? <WorkspaceDirectory {...props} path={f.id} /> : rows(f, color))}
            </div>
          );
        })}
      </>
    );
  }

  return (
    <section aria-label={props.label} className="border-b border-border/70">
      <header className="flex min-h-10 items-center gap-1 px-2">
        <h3 className="text-sm font-semibold">{props.label}</h3>
        <span className="rounded bg-muted px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
          {total}
          {query.data?.truncated ? "+" : ""}
        </span>
        <div className="grow" />
        {!!total && (
          <Menu>
            <MenuTrigger render={<Button size="xs" variant="ghost" />}>
              <ArrowDownAZ />
              <T>Sort</T>
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuRadioGroup
                value={arrangement}
                onValueChange={(value) => setArrangement(value as ContextArrangement)}
              >
                <MenuRadioItem value="folder">
                  <T>Groups and folders</T>
                </MenuRadioItem>
                <MenuRadioItem value="title">
                  <T>By title</T>
                </MenuRadioItem>
                <MenuRadioItem value="type">
                  <T>By file type</T>
                </MenuRadioItem>
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
        )}
        {writable && (
          <Menu>
            <MenuTrigger disabled={props.busy} render={<Button size="xs" variant="ghost" />}>
              <Plus />
              <T>Add</T>
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => setAdding(true)}>
                <Globe2 />
                <T>Web page</T>
              </MenuItem>
              <MenuItem onClick={props.onImport}>
                <Upload />
                {props.importLabel}
              </MenuItem>
            </MenuPopup>
          </Menu>
        )}
      </header>
      {!!total && (
        <div
          role="group"
          aria-label={gt`Filter by file type`}
          className="flex flex-wrap gap-1 border-t border-border/50 px-2 py-2"
        >
          {contextTypes
            .filter((t) => counts[t] || t === filter)
            .map((t) => {
              const Icon = icons[t];
              return (
                <SharedTooltipTrigger
                  key={t}
                  label={typeLabel[t]}
                  render={
                    <button
                      type="button"
                      aria-label={typeLabel[t]}
                      aria-pressed={filter === t}
                      className="flex h-7 items-center gap-1 rounded-full border bg-background px-2 text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:border-primary/50 aria-pressed:bg-primary/10 aria-pressed:text-primary"
                      onClick={() => setFilter(t === filter ? null : t)}
                    />
                  }
                >
                  <Icon size={13} />
                  {counts[t]}
                </SharedTooltipTrigger>
              );
            })}
        </div>
      )}
      <div className="space-y-0.5 px-1.5 pb-2">
        {query.error && (
          <p role="alert" className="p-1 text-xs text-destructive">
            {query.error}
          </p>
        )}
        {!query.data && !query.error && (
          <p className="p-1 text-xs text-muted-foreground">
            <T>Loading…</T>
          </p>
        )}
        {query.data && !total && !root.folders.length && (
          <p className="p-1 text-xs text-muted-foreground">
            <T>No files yet</T>
          </p>
        )}
        {query.data?.truncated && browseFolders ? (
          <>
            {props.root.some((entry) => entry.path === "sources" && entry.kind === "directory") && (
              <WorkspaceDirectory {...props} path="sources" />
            )}
            <Entries
              {...props}
              entries={props.root.filter((e) => projectFileBucket(e.path) === "sources")}
              truncated={props.rootTruncated}
            />
          </>
        ) : (
          rows(root, contextGroupColor(""))
        )}
        {query.data?.truncated && (
          <div className="p-1 text-xs text-muted-foreground">
            <T>Folder listing is truncated.</T>
            <Button size="xs" variant="ghost" onClick={() => setBrowseFolders(!browseFolders)}>
              {browseFolders ? gt`Show groups` : gt`Browse folders`}
            </Button>
          </div>
        )}
      </div>
      {adding && props.onCreated && (
        <WorkspaceAddWebPage
          environmentId={props.environmentId}
          cwd={props.cwd}
          onClose={() => setAdding(false)}
          onCreated={(path) => {
            setAdding(false);
            setFilter(null);
            props.onCreated?.(path);
          }}
        />
      )}
    </section>
  );
}
