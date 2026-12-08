import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogHeader,
  DialogFooter,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { captureWebPage } from "./workspaceWebPage";
import { webPageFilename } from "./workspaceWebPageIdentity";

export default function WorkspaceAddWebPage({
  environmentId,
  cwd,
  onCreated,
  onClose,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  onCreated: (path: string) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const read = useAtomCommand(projectEnvironment.readWebPageResource, { reportFailure: false });
  const write = useAtomCommand(projectEnvironment.createFile, { reportFailure: false });
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel in-flight archive reads when the project or dialog closes.
  useEffect(() => () => running.current?.abort(), []);
  const save = async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    const captureAndSave = async () => {
      const original = new URL(url.trim());
      const page = await captureWebPage(original.href, async (input) => {
        controller.signal.throwIfAborted();
        const result = await read({ environmentId, input }, { signal: controller.signal });
        controller.signal.throwIfAborted();
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        return result.value;
      });
      for (let copy = 1; copy <= 100; copy++) {
        controller.signal.throwIfAborted();
        const relativePath = "sources/" + webPageFilename(page.title, page.url, copy);
        const saved = await write({
          environmentId,
          input: { cwd, relativePath, contents: page.html },
        });
        if (saved._tag === "Success") {
          onCreated(saved.value.relativePath);
          return;
        }
        const issue = squashAtomCommandFailure(saved);
        if (!(issue instanceof Error) || !issue.message.includes("already exists")) throw issue;
      }
      throw new Error(gt`Too many saved copies with this title.`);
    };
    await captureAndSave()
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : gt`Could not save the web page.`);
      })
      .finally(() => {
        running.current = null;
        if (!controller.signal.aborted) setBusy(false);
      });
  };
  const close = () => {
    running.current?.abort();
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt`Add web page`}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <form
            id="workspace-add-page"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="grid gap-3"
          >
            <label className="grid gap-1.5 text-sm">
              {gt`Web address`}
              <Input
                autoFocus
                type="url"
                required
                maxLength={8192}
                placeholder="https://"
                disabled={busy}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={close}>{gt`Cancel`}</Button>
          <Button type="submit" form="workspace-add-page" disabled={busy || !url.trim()}>
            {busy ? gt`Saving page…` : gt`Save page`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
