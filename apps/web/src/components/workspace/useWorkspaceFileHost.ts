import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import {
  isHostPath,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { useLayoutEffect } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import {
  hostProjectFileActions,
  selectActiveRightPanelSurface,
  useRightPanelStore,
} from "~/rightPanelStore";
import { filesystemEnvironment } from "~/state/filesystem";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { useWorkspacePanel } from "./workspaceOrganization";

export function useWorkspaceFileHost(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
  key: string | null,
  cwd: string | null,
  folder: string,
  background: boolean,
) {
  const metadata = useStableCallback(
    useAtomQueryRunner(filesystemEnvironment.getMetadata, {
      reportFailure: false,
      refresh: true,
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- route host file-open events and restored native file panels into the current project's viewer.
  useLayoutEffect(() => {
    if (background || !environmentId || !threadId || !key || !cwd) return;
    const ref = scopeThreadRef(environmentId, threadId);
    let mounted = true;
    const open = (requested: string, line: number | null) => {
      const absolute = isHostPath(requested) ? requested : resolveWorkspaceFilePath(requested, cwd);
      const relative = workspaceRelativeFilePath(absolute, cwd);
      if (!relative) return false;
      const parts: string[] = [];
      for (const part of relative.split("/")) {
        if (part === "..") parts.pop();
        else if (part && part !== ".") parts.push(part);
      }
      const path = parts.join("/");
      useWorkspacePanel.getState().show(key);
      if (path) {
        const request = useWorkspacePanel.getState();
        void metadata({
          environmentId,
          input: { paths: [resolveWorkspaceFilePath(path, cwd)] },
        }).then((result) => {
          if (!mounted || useWorkspacePanel.getState() !== request) return;
          request.select(
            folder,
            path,
            result._tag === "Success" && result.value.entries[0]?.kind === "directory",
            line,
          );
        });
      }
      return true;
    };
    const unregister = hostProjectFileActions(ref, open);
    // An older installation may already have a native file tab selected, including when
    // the right panel is reopened from its keyboard shortcut.
    const restore = () => {
      const panel = useRightPanelStore.getState();
      const surface = selectActiveRightPanelSurface(panel.byThreadKey, ref);
      if (surface?.kind === "files" || (surface?.kind === "file" && !surface.attachment)) {
        if (
          open(
            surface.kind === "files" ? "." : surface.relativePath,
            surface.kind === "file" ? surface.revealLine : null,
          )
        )
          panel.close(ref);
      }
    };
    const unsubscribe = useRightPanelStore.subscribe(restore);
    restore();
    return () => {
      mounted = false;
      unsubscribe();
      unregister();
    };
  }, [background, cwd, environmentId, folder, key, metadata, threadId]);
}
