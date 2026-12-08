import { T, useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FolderOpen,
  Layers2,
  ListTree,
  Plus,
  Search,
  Settings2,
  SquarePen,
} from "lucide-react";
import { useState } from "react";
import { openCommandPalette } from "~/commandPaletteBus";
import { shortcutLabelForCommand } from "~/keybindings";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useProjects, useVisibleThreadShells } from "~/state/entities";
import { Button } from "../ui/button";
import { useSidebarMobile } from "../ui/sidebar";
import { openWorkspaceDialog } from "./WorkspaceDialog";
import {
  PERSONAL,
  useOpenWorkspaceProject,
  useWorkspacePanel,
  workspaceAreas,
} from "./workspaceOrganization";

export function WorkspaceSidebar({ showThreads }: { showThreads: () => void }) {
  const gt = useGT();
  const searchLabel = gt`Search threads and commands`;
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const searchShortcut = shortcutLabelForCommand(keybindings, "commandPalette.toggle");
  const { environments } = useEnvironments();
  const primary = usePrimaryEnvironmentId();
  const projects = useProjects().filter((p) => !p.archivedAt);
  const threads = useVisibleThreadShells().filter((t) => !t.archivedAt && !t.deletedAt);
  const current = useThreadRouteRef();
  const navigate = useNavigate();
  const { setOpenMobile } = useSidebarMobile();
  const openProject = useOpenWorkspaceProject();
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  function flip(key: string) {
    setFolded((old) => ({ ...old, [key]: !old[key] }));
  }
  const quickIds = new Set(
    projects.filter((p) => p.isScratch).map((p) => JSON.stringify([p.environmentId, p.id])),
  );
  const quick = threads
    .filter((t) => quickIds.has(JSON.stringify([t.environmentId, t.projectId])))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const start = () => {
    setOpenMobile(false);
    useWorkspacePanel.getState().show(null);
    void navigate({ to: "/" });
  };
  const newArea = (environmentId: EnvironmentId) =>
    openWorkspaceDialog({ kind: "newWorkspace", environmentId });
  const activeProject = threads.find(
    (t) => t.id === current?.threadId && t.environmentId === current.environmentId,
  )?.projectId;
  return (
    <div className="flex h-full min-h-0 flex-col bg-workspace-rail text-foreground dark:bg-sidebar">
      <div className="drag-region h-[var(--workspace-topbar-height)] shrink-0" />
      <div className="flex items-center gap-2 px-4 pb-4 pt-1">
        <Layers2
          aria-hidden
          className="size-6 text-workspace-accent dark:text-workspace-accent-dark"
        />
        <span className="flex-1 text-lg font-semibold tracking-tight">
          <T>Workspace</T>
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={searchLabel}
          title={searchShortcut ? `${searchLabel} (${searchShortcut})` : searchLabel}
          onClick={() => openCommandPalette()}
        >
          <Search />
        </Button>
      </div>
      <div className="grid px-3 pb-5">
        <Button size="default" variant="outline" onClick={start}>
          <SquarePen />
          <T>New chat</T>
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        <div className="flex h-8 items-center justify-between px-2">
          <span className="text-3xs font-semibold uppercase tracking-widest text-muted-foreground">
            <T>Workspaces</T>
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`New workspace`}
            disabled={!primary}
            onClick={() => {
              if (primary) newArea(primary);
            }}
          >
            <Plus />
          </Button>
        </div>
        {environments.map((env) => (
          <div key={env.environmentId}>
            {environments.length > 1 && (
              <div className="px-2 py-2 text-xs text-muted-foreground">{env.label}</div>
            )}
            {Object.entries(workspaceAreas(env.serverConfig?.settings)).map(([area, info]) => {
              const key = JSON.stringify([env.environmentId, area]);
              const members = projects.filter(
                (p) =>
                  !p.isScratch &&
                  p.environmentId === env.environmentId &&
                  (env.serverConfig?.settings.workspaceProjectAreas[p.id] ?? PERSONAL) === area,
              );
              return (
                <section key={area}>
                  <div className="group flex min-h-8 items-center gap-0.5">
                    <button
                      className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-sm font-semibold hover:bg-accent"
                      aria-expanded={!folded[key]}
                      onClick={() => flip(key)}
                    >
                      {folded[key] ? (
                        <ChevronRight className="size-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="size-3.5 shrink-0" />
                      )}
                      <span className="truncate">{info.name}</span>
                    </button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt`Settings for ${{ workspace: info.name }}`}
                      onClick={() =>
                        openWorkspaceDialog({
                          kind: "editWorkspace",
                          area,
                          environmentId: env.environmentId,
                        })
                      }
                    >
                      <Ellipsis />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt`New project in ${{ workspace: info.name }}`}
                      onClick={() =>
                        openWorkspaceDialog({
                          kind: "newProject",
                          area,
                          environmentId: env.environmentId,
                        })
                      }
                    >
                      <Plus />
                    </Button>
                  </div>
                  {!folded[key] && (
                    <div className="mb-2 ml-4 border-l border-border pl-2">
                      {members.map((p) => {
                        const active =
                          activeProject === p.id && current?.environmentId === p.environmentId;
                        return (
                          <div
                            key={p.id}
                            className={`group flex items-center rounded-md ${active ? "bg-workspace-accent/10 text-workspace-accent dark:text-workspace-accent-dark" : "hover:bg-accent"}`}
                          >
                            <button
                              className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm"
                              aria-current={active ? "page" : undefined}
                              onClick={() => {
                                setOpenMobile(false);
                                void openProject(p);
                              }}
                            >
                              {p.title}
                            </button>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={gt`Open files for ${{ project: p.title }}`}
                              onClick={() => {
                                setOpenMobile(false);
                                void openProject(p, true);
                              }}
                            >
                              <FolderOpen />
                            </Button>
                          </div>
                        );
                      })}
                      {members.length === 0 && (
                        <button
                          className="rounded px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() =>
                            openWorkspaceDialog({
                              kind: "newProject",
                              area,
                              environmentId: env.environmentId,
                            })
                          }
                        >
                          <T>Create a project</T>
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ))}
        <div className="my-3 border-t border-border" />
        <button
          aria-expanded={!folded.quick}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-sm font-semibold hover:bg-accent"
          onClick={() => flip("quick")}
        >
          {folded.quick ? (
            <ChevronRight className="size-3.5" />
          ) : (
            <ChevronDown className="size-3.5" />
          )}
          {gt`Quick Chats`}
        </button>
        {!folded.quick && (
          <div className="ml-4 border-l border-border pl-2">
            {quick.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                <T>No chats yet</T>
              </p>
            )}
            {quick.map((t) => {
              const active =
                t.id === current?.threadId && t.environmentId === current.environmentId;
              return (
                <button
                  aria-current={active ? "page" : undefined}
                  key={JSON.stringify([t.environmentId, t.id])}
                  className={`block w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent ${active ? "bg-workspace-accent/10 text-workspace-accent dark:text-workspace-accent-dark" : ""}`}
                  onClick={() => {
                    setOpenMobile(false);
                    useWorkspacePanel.getState().show(null);
                    void navigate({
                      to: "/$environmentId/$threadId",
                      params: scopeThreadRef(t.environmentId, t.id),
                    });
                  }}
                >
                  {t.title}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-border px-3 py-2">
        <Button variant="ghost-muted" size="sm" onClick={showThreads}>
          <ListTree />
          <T>All threads</T>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`App settings`}
          onClick={() => {
            setOpenMobile(false);
            void navigate({ to: "/settings" });
          }}
        >
          <Settings2 />
        </Button>
      </div>
    </div>
  );
}
