import {
  type EnvironmentId,
  WORKSPACE_CONTEXT_TOPICS_FILE,
  WorkspaceContextTopics,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { Ellipsis } from "lucide-react";
import { useId, useState } from "react";
import { useProjectFileQuery } from "../files/projectFilesQueryState";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";

const decodeTopics = Schema.decodeUnknownSync(Schema.fromJsonString(WorkspaceContextTopics));

function readTopics(contents?: string) {
  const byPath: Record<string, string> = Object.create(null);
  if (contents) {
    try {
      Object.assign(byPath, decodeTopics(contents).byPath);
    } catch {
      // Keep the source list available. Mutations validate this metadata before writing.
    }
  }
  return { byPath, names: [...new Set(Object.values(byPath))].sort((a, b) => a.localeCompare(b)) };
}

export function useContextTopics(environmentId: EnvironmentId, cwd: string, revision?: string) {
  const file = useProjectFileQuery(
    environmentId,
    cwd,
    WORKSPACE_CONTEXT_TOPICS_FILE,
    true,
    useMessages(),
    revision,
  );
  const change = useAtomCommand(projectEnvironment.setContextTopic);
  const metadata = readTopics(file.data?.contents);

  async function assign(relativePath: string, topic: string | null) {
    const result = await change({ environmentId, input: { cwd, relativePath, topic } });
    if (result._tag === "Failure") return false;
    file.refresh();
    return true;
  }
  return { ...metadata, assign };
}

export function ContextTopicMenu({
  path,
  topics,
}: {
  path: string;
  topics: ReturnType<typeof useContextTopics>;
}) {
  const gt = useGT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const assign = async (value: string | null) => {
    if (busy) return;
    setBusy(true);
    await topics
      .assign(path, value)
      .then((assigned) => {
        if (assigned) setOpen(false);
      })
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Menu>
        <span className="shrink-0 opacity-0 group-hover/context-row:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <MenuTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Group source`}
                title={gt`Group source`}
                disabled={busy}
              />
            }
          >
            <Ellipsis />
          </MenuTrigger>
        </span>
        <MenuPopup align="end" className="max-h-80 overflow-y-auto">
          <MenuItem
            onClick={() => {
              setName("");
              setOpen(true);
            }}
          >{gt`New group…`}</MenuItem>
          {topics.names.map((topic) => (
            <MenuItem
              key={topic}
              disabled={topic === topics.byPath[path]}
              onClick={() => void assign(topic)}
            >
              {topic}
            </MenuItem>
          ))}
          {topics.byPath[path] && (
            <MenuItem onClick={() => void assign(null)}>{gt`Remove from group`}</MenuItem>
          )}
        </MenuPopup>
      </Menu>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!busy) setOpen(next);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>{gt`New source group`}</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <form
                id={id}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (name.trim()) void assign(name.trim());
                }}
              >
                <label className="grid gap-1.5 text-sm">
                  {gt`Group name`}
                  <Input autoFocus maxLength={120} required value={name} onValueChange={setName} />
                </label>
              </form>
            </DialogPanel>
            <DialogFooter>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setOpen(false)}
              >{gt`Cancel`}</Button>
              <Button type="submit" form={id} disabled={busy || !name.trim()}>{gt`Create`}</Button>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}
