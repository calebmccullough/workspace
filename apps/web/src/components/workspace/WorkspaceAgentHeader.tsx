import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Maximize2, Plus, X } from "lucide-react";
import { cn } from "~/lib/utils";
import { connectionPhaseDotClassName } from "../ConnectionStatusDot";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

function isBackground(thread: EnvironmentThreadShell) {
  return (
    thread.lineage.relationshipToParent === "subagent" ||
    !!thread.delegatedFrom ||
    !!thread.workflowRun
  );
}

const tab =
  "h-8 shrink-0 border-b-2 border-transparent px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground data-[active=true]:border-foreground data-[active=true]:text-foreground";

export function WorkspaceAgentHeader(props: {
  phase: EnvironmentConnectionPhase;
  threads: readonly EnvironmentThreadShell[];
  main: ThreadId | null;
  current: ThreadId | null;
  scratch: boolean;
  onOpen: (threadId: ThreadId) => void;
  onNewSideChat: (() => void) | null;
  onExpand: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const connected = props.phase === "connected";
  const connecting = props.phase === "connecting" || props.phase === "reconnecting";
  const status = connected ? gt`Connected` : connecting ? gt`Connecting…` : gt`Disconnected`;
  const side = props.threads.filter((thread) => thread.id !== props.main && !isBackground(thread));
  const background = props.threads.filter(isBackground);
  return (
    <>
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-2.5">
        <h2 className="text-sm font-semibold">{gt`Agent`}</h2>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
          <span className={cn("size-1.5 rounded-full", connectionPhaseDotClassName(props.phase))} />
          {status}
        </span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={gt`Back to chat`}
          title={gt`Back to chat`}
          onClick={props.onExpand}
        >
          <Maximize2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={gt`Close`}
          title={gt`Close`}
          onClick={props.onClose}
        >
          <X />
        </Button>
      </header>
      {!props.scratch && (
        <nav
          aria-label={gt`Project conversations`}
          className="flex shrink-0 items-stretch border-b px-1"
        >
          <button
            type="button"
            className={tab}
            data-active={props.current === props.main}
            disabled={!props.main}
            onClick={() => {
              if (props.main) props.onOpen(props.main);
            }}
          >{gt`Main`}</button>
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  className={tab}
                  data-active={side.some((t) => t.id === props.current)}
                />
              }
            >{gt`Side chats`}</MenuTrigger>
            <MenuPopup align="start">
              {side.map((thread) => (
                <MenuItem key={thread.id} onClick={() => props.onOpen(thread.id)}>
                  {thread.title}
                </MenuItem>
              ))}
              {props.onNewSideChat && (
                <MenuItem onClick={props.onNewSideChat}>
                  <Plus />
                  {gt`New side chat`}
                </MenuItem>
              )}
              {!side.length && !props.onNewSideChat && (
                <MenuItem disabled>{gt`No chats yet`}</MenuItem>
              )}
            </MenuPopup>
          </Menu>
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  className={tab}
                  data-active={background.some((t) => t.id === props.current)}
                />
              }
            >{gt`Background`}</MenuTrigger>
            <MenuPopup align="end">
              {background.map((thread) => (
                <MenuItem key={thread.id} onClick={() => props.onOpen(thread.id)}>
                  {thread.title}
                </MenuItem>
              ))}
              {!background.length && <MenuItem disabled>{gt`No background chats`}</MenuItem>}
            </MenuPopup>
          </Menu>
        </nav>
      )}
    </>
  );
}
