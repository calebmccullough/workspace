import { T, useGT } from "gt-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { useState } from "react";
import { create } from "zustand";
import { useEnvironment } from "~/state/environments";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { projectEnvironment } from "~/state/projects";
import { randomUUID } from "~/lib/utils";
import type { DraftId } from "~/composerDraftStore";
import { moveDraftToProject } from "~/lib/moveDraftToProject";
import { waitForProject } from "~/state/entities";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import {
  PERSONAL,
  useOpenWorkspaceProject,
  useSaveOrganization,
  workspaceAreas,
} from "./workspaceOrganization";

type DialogAction =
  | { kind: "newWorkspace" }
  | { kind: "editWorkspace"; area: string }
  | { kind: "newProject"; area: string; draftId?: DraftId }
  | { kind: "editProject"; projectId: ProjectId; name: string; area: string }
  | { kind: "promote"; threadId: ThreadId; name: string };
type Request = DialogAction & { environmentId: EnvironmentId };

const useDialog = create<{ request: Request | null }>(() => ({ request: null }));
export function openWorkspaceDialog(request: Request) {
  useDialog.setState({ request });
}
function close() {
  useDialog.setState({ request: null });
}

export function WorkspaceDialogHost() {
  const request = useDialog((s) => s.request);
  return request ? <WorkspaceDialog key={JSON.stringify(request)} request={request} /> : null;
}

function WorkspaceDialog({ request }: { request: Request }) {
  const gt = useGT();
  const { environmentId, kind } = request;
  const areas = workspaceAreas(useEnvironment(environmentId)?.serverConfig?.settings);
  const initialArea = "area" in request ? request.area : PERSONAL;
  const [area, setArea] = useState(initialArea);
  const [name, setName] = useState(
    "name" in request
      ? request.name
      : kind === "editWorkspace"
        ? (areas[initialArea]?.name ?? "")
        : "",
  );
  const [journalism, setJournalism] = useState(areas[initialArea]?.journalism ?? false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const save = useSaveOrganization();
  const createProject = useAtomCommand(projectEnvironment.createNew);
  const promote = useAtomCommand(projectEnvironment.createFromThread);
  const rename = useOrchestrationCommand(projectEnvironment.update);
  const open = useOpenWorkspaceProject();
  const canSave = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const editsWorkspace = kind === "newWorkspace" || kind === "editWorkspace";
  const title = {
    newWorkspace: gt`New workspace`,
    editWorkspace: gt`Workspace settings`,
    newProject: gt`New project`,
    editProject: gt`Project settings`,
    promote: gt`Promote to project`,
  }[kind];
  // Keep the native project ID if the profile write or rename needs a retry.
  const [made, setMade] = useState<ProjectId | null>(null);
  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy || !canSave || (!editsWorkspace && !canOperate)) return;
    const apply = async () => {
      if (kind === "newWorkspace" || kind === "editWorkspace") {
        return save(environmentId, {
          workspaceAreas: {
            [kind === "newWorkspace" ? randomUUID() : request.area]: {
              name: trimmed,
              journalism,
            },
          },
        });
      }
      let id = kind === "editProject" ? request.projectId : made;
      if (!id) {
        const result =
          kind === "promote"
            ? await promote({ environmentId, input: { threadId: request.threadId, name: trimmed } })
            : await createProject({ environmentId, input: { name: trimmed } });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        id = result.value.projectId;
        setMade(id);
      }
      const ok = await save(environmentId, {
        workspaceProjectAreas: { [id]: area },
        ...(kind === "promote" ? { workspaceMainThreads: { [id]: request.threadId } } : {}),
      });
      if (!ok) return false;
      if (kind === "editProject" || made) {
        const result = await rename({ environmentId, input: { projectId: id, title: trimmed } });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      }
      if (kind === "newProject") {
        const p = await waitForProject(scopeProjectRef(environmentId, id));
        if (p && !(request.draftId && moveDraftToProject(request.draftId, p))) await open(p);
      }
      return true;
    };
    setBusy(true);
    setFailure("");
    try {
      if (await apply()) close();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !busy) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <form
            id="workspace-editor"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
            className="grid gap-4"
          >
            <label className="grid gap-1.5 text-sm font-medium">
              {editsWorkspace ? gt`Workspace name` : gt`Project name`}
              <Input
                autoFocus
                required
                maxLength={editsWorkspace ? 120 : 180}
                value={name}
                onValueChange={setName}
                placeholder={editsWorkspace ? gt`e.g. Fact checks` : gt`Project name`}
              />
            </label>
            {editsWorkspace ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={journalism}
                  onChange={(event) => setJournalism(event.target.checked)}
                />{" "}
                <T>Journalism tools</T>
              </label>
            ) : (
              <div className="grid gap-1.5 text-sm font-medium">
                <span id="area-label">
                  <T>Workspace</T>
                </span>
                <Select
                  value={area}
                  onValueChange={(value) => {
                    if (value) setArea(value);
                  }}
                >
                  <SelectTrigger aria-labelledby="area-label">
                    {areas[area]?.name ?? gt`My workspace`}
                  </SelectTrigger>
                  <SelectPopup>
                    {Object.entries(areas).map(([key, item]) => (
                      <SelectItem key={key} value={key}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            )}
            {failure && (
              <p role="alert" className="text-sm text-destructive">
                {failure}
              </p>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            <T>Cancel</T>
          </Button>
          <Button
            type="submit"
            form="workspace-editor"
            disabled={!name.trim() || busy || !canSave || (!editsWorkspace && !canOperate)}
          >
            {busy
              ? gt`Saving…`
              : kind === "promote"
                ? gt`Promote`
                : kind.includes("new")
                  ? gt`Create`
                  : gt`Save`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
