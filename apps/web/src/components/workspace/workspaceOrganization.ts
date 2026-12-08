import { msg } from "gt-react";
import { m } from "~/i18n/messages";
import {
  scopedProjectKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ServerSettings, ServerSettingsPatch } from "@t3tools/contracts";
import { isWorkspaceDraft } from "./workspaceDraftIdentity";
import { resolveWorkspaceMain } from "./workspaceMain";
import { useNavigate } from "@tanstack/react-router";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { resolveStorage } from "~/lib/storage";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentThreadShells } from "~/state/threads";
import { readWorkspaceThreadFamily } from "~/state/orchestration";
import { readEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { toastManager } from "../ui/toast";

export const PERSONAL = "personal";

export function workspaceAreas(settings: ServerSettings | undefined) {
  return {
    [PERSONAL]: { name: m(msg("My workspace")), journalism: false },
    ...settings?.workspaceAreas,
  } as Record<string, { name: string; journalism: boolean }>;
}

export function visibleProjectThreads(
  project: EnvironmentProject,
  threads: ReadonlyArray<EnvironmentThreadShell>,
) {
  return threads
    .filter(
      (t) =>
        t.environmentId === project.environmentId &&
        t.projectId === project.id &&
        !t.deletedAt &&
        !t.archivedAt,
    )
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function useSaveOrganization() {
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  return async (environmentId: EnvironmentId, patch: ServerSettingsPatch) => {
    const result = await update({ environmentId, input: { patch } });
    if (result._tag === "Success") return true;
    const reason = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title: m(msg("Could not save workspace")),
      description: reason instanceof Error ? reason.message : String(reason),
    });
    return false;
  };
}

interface WorkspaceLineReveal {
  readonly path: string;
  readonly line: number;
  readonly requestId: number;
}

export interface WorkspaceFileTabs {
  readonly lines: Readonly<Record<string, WorkspaceLineReveal | null>>;
  readonly selectedPath: string | null;
  readonly draftPath: string | null;
  readonly referencePath: string | null;
  readonly split: boolean;
  readonly openPaths: readonly string[];
  readonly revealDirectory: string | null;
}

export const emptyWorkspaceTabs: WorkspaceFileTabs = {
  lines: {},
  selectedPath: null,
  draftPath: null,
  referencePath: null,
  split: false,
  openPaths: [],
  revealDirectory: null,
};

export const useWorkspacePanel = create<{
  fileProjectKey: string | null;
  tabs: Record<string, WorkspaceFileTabs>;
  show: (key: string | null) => void;
  select: (folder: string, path: string | null, directory?: boolean, line?: number | null) => void;
  toggleSplit: (folder: string) => void;
  closeTab: (folder: string, path: string) => void;
}>()(
  persist(
    (set) => ({
      fileProjectKey: null,
      tabs: {},
      show: (fileProjectKey) => set({ fileProjectKey }),
      select: (folder, path, directory = false, line) =>
        set((state) => {
          const tabs = state.tabs[folder] ?? emptyWorkspaceTabs;
          const next = directory
            ? { ...tabs, revealDirectory: path }
            : {
                ...tabs,
                ...(path &&
                  (isWorkspaceDraft(path) ? { draftPath: path } : { referencePath: path })),
                lines:
                  path && line !== undefined
                    ? {
                        ...tabs.lines,
                        [path]:
                          line === null
                            ? null
                            : { path, line, requestId: (tabs.lines[path]?.requestId ?? 0) + 1 },
                      }
                    : tabs.lines,
                selectedPath: path,
                openPaths:
                  path && !tabs.openPaths.includes(path)
                    ? [...tabs.openPaths, path]
                    : tabs.openPaths,
                revealDirectory: null,
              };
          return { tabs: { ...state.tabs, [folder]: next } };
        }),
      toggleSplit: (folder) =>
        set((state) => {
          const tabs = state.tabs[folder];
          if (!tabs?.draftPath) return state;
          return {
            tabs: {
              ...state.tabs,
              [folder]: {
                ...tabs,
                selectedPath: tabs.draftPath,
                split: !tabs.split,
              },
            },
          };
        }),
      closeTab: (folder, path) =>
        set((state) => {
          const tabs = state.tabs[folder];
          if (!tabs || !tabs.openPaths.includes(path)) return state;
          const index = tabs.openPaths.indexOf(path);
          const openPaths = tabs.openPaths.filter((open) => open !== path);
          const selectedPath =
            tabs.selectedPath === path
              ? (openPaths[Math.min(index, openPaths.length - 1)] ?? null)
              : tabs.selectedPath;
          const draftPath =
            selectedPath && isWorkspaceDraft(selectedPath)
              ? selectedPath
              : path === tabs.draftPath
                ? (openPaths.findLast(isWorkspaceDraft) ?? null)
                : tabs.draftPath;
          const referencePath =
            selectedPath && !isWorkspaceDraft(selectedPath)
              ? selectedPath
              : path === tabs.referencePath
                ? (openPaths.findLast((open) => !isWorkspaceDraft(open)) ?? null)
                : tabs.referencePath;
          const { [path]: _closed, ...lines } = tabs.lines;
          return {
            tabs: {
              ...state.tabs,
              [folder]: {
                ...tabs,
                selectedPath,
                openPaths,
                lines,
                draftPath,
                referencePath,
                split: tabs.split && !!draftPath,
              },
            },
          };
        }),
    }),
    {
      name: "workspace:project-file-tabs:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: ({ tabs }) => ({
        tabs: Object.fromEntries(
          Object.entries(tabs)
            .filter(([, tab]) => tab.openPaths.length > 0)
            .map(([folder, tab]) => [folder, { ...tab, revealDirectory: null, lines: {} }]),
        ),
      }),
    },
  ),
);

export function useOpenWorkspaceProject() {
  const openDraft = useNewThreadHandler();
  const navigate = useNavigate();
  const save = useSaveOrganization();
  const readFamily = useAtomCommand(readWorkspaceThreadFamily);
  return async (project: EnvironmentProject, files = false) => {
    const ref = scopeProjectRef(project.environmentId, project.id);
    const settings = readEnvironment(project.environmentId)?.serverConfig?.settings;
    const preferred = settings?.workspaceMainThreads?.[project.id] ?? null;
    const visible = visibleProjectThreads(
      project,
      appAtomRegistry.get(environmentThreadShells.visibleThreadShellsAtom),
    );
    let main = resolveWorkspaceMain(project.id, preferred, visible, visible);
    if (preferred && !visible.some((t) => t.id === preferred)) {
      // The live shell omits older settled threads. Consult the native family before replacing Main.
      const result = await readFamily({
        environmentId: project.environmentId,
        input: { threadId: preferred, compactShell: true, compactIds: true },
      });
      if (result._tag === "Failure") {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: m(msg("Could not open Main chat")),
          description: error instanceof Error ? error.message : String(error),
        });
        return;
      }
      main = resolveWorkspaceMain(project.id, preferred, result.value.threads, visible);
    }
    if (main !== preferred) {
      await save(project.environmentId, { workspaceMainThreads: { [project.id]: main } });
    }
    useWorkspacePanel.getState().show(files ? scopedProjectKey(ref) : null);
    if (main) {
      await navigate({
        to: "/$environmentId/$threadId",
        params: scopeThreadRef(project.environmentId, main),
      });
    } else {
      await openDraft(ref, { envMode: "local" });
    }
  };
}
