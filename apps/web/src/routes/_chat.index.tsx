import { T, useGT } from "gt-react";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { EnvironmentId } from "@t3tools/contracts";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { HostedEmptyState } from "~/components/HostedEmptyState";
import { useScratchProject } from "~/hooks/useScratchProject";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useWorkspacePanel } from "~/components/workspace/workspaceOrganization";

function WorkspaceHome() {
  const gt = useGT();
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const target = scratchEnvironmentId(usePrimaryEnvironmentId());
  const router = useRouter();
  const open = useNewThreadHandler();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const start = useStableCallback(async (env: EnvironmentId) => {
    if (started.current || router.state.location.pathname !== "/") return;
    started.current = true;
    useWorkspacePanel.getState().show(null);
    try {
      const scratch = await openScratchProject(env);
      if (router.state.location.pathname !== "/") return;
      if (
        scratch &&
        (await open(scopeProjectRef(env, scratch.id), { replace: true, envMode: "local" }))
      )
        return;
      setFailed(true);
    } catch {
      setFailed(true);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- open the native scratch draft once the local server has provided its scratch folder.
  useEffect(() => {
    if (target) void start(target);
  }, [start, target]);
  if (authGateState.status === "hosted-static" && isReady && environments.length === 0)
    return <HostedEmptyState />;
  return (
    <SidebarInset className="grid h-dvh place-items-center">
      <div className="grid justify-items-center gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          <T>Workspace</T>
        </h1>
        <p className="text-sm text-muted-foreground" role="status">
          {failed
            ? gt`Could not open the chat.`
            : target
              ? gt`Opening your chat…`
              : gt`Connecting to your workspace…`}
        </p>
        {failed && (
          <Button
            onClick={() => {
              started.current = false;
              setFailed(false);
              if (target) void start(target);
            }}
          >
            <T>Try again</T>
          </Button>
        )}
      </div>
    </SidebarInset>
  );
}
export const Route = createFileRoute("/_chat/")({ component: WorkspaceHome });
