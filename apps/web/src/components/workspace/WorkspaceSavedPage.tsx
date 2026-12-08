import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ExternalLink, Globe2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useAssetUrlState } from "~/assets/assetUrls";
import { ensureLocalApi } from "~/localApi";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Button } from "../ui/button";
import { FileSurfaceLoading } from "../files/fileSurfaceChrome";
import { openWebPageArchive } from "./workspaceWebPage";

function Page({ src }: { src: string }) {
  const gt = useGT();
  const [snapshot, setSnapshot] = useState<ReturnType<typeof openWebPageArchive> | null>(null);
  const [failed, setFailed] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read the full local asset (the editor's text API truncates large documents) and cancel on close.
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      const res = await fetch(src, { signal: abort.signal });
      if (!res.ok || !res.body) throw new Error("Could not read saved page");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let size = 0,
        text = "";
      for (;;) {
        const item = await reader.read();
        if (item.done) break;
        size += item.value.length;
        if (size > 16 * 1024 * 1024) {
          await reader.cancel();
          throw new Error("Page too large");
        }
        text += decoder.decode(item.value, { stream: true });
      }
      if (!abort.signal.aborted) setSnapshot(openWebPageArchive(text + decoder.decode()));
    })().catch(() => {
      if (!abort.signal.aborted) setFailed(true);
    });
    return () => abort.abort();
  }, [src]);
  if (failed)
    return (
      <p
        role="alert"
        className="m-4 text-sm text-destructive"
      >{gt`Could not read the saved web page.`}</p>
    );
  if (!snapshot) return <FileSurfaceLoading />;
  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs text-muted-foreground">
        <Globe2 className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 select-text truncate">{snapshot.url}</span>
        <SharedTooltipTrigger
          label={snapshot.savedAt}
          render={<span className="shrink-0" />}
        >{gt`Saved copy`}</SharedTooltipTrigger>
        {snapshot.url && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              if (snapshot.url) void ensureLocalApi().shell.openExternal(snapshot.url);
            }}
          >
            {gt`Open in browser`}
            <ExternalLink />
          </Button>
        )}
      </div>
      <iframe
        title={snapshot.title || gt`Saved web page`}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={snapshot.html}
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
    </>
  );
}
export default function WorkspaceSavedPage(props: {
  environmentId: EnvironmentId;
  cwd: string;
  path: string;
  revision: string;
}) {
  const gt = useGT();
  const asset = useAssetUrlState(
    props.environmentId,
    { _tag: "draft-workspace-file", cwd: props.cwd, path: props.path, disposition: "attachment" },
    props.revision,
  );
  if (asset._tag === "Failure")
    return (
      <p
        role="alert"
        className="m-4 text-sm text-destructive"
      >{gt`Could not read the saved web page.`}</p>
    );
  if (asset._tag !== "Success") return <FileSurfaceLoading />;
  return <Page key={asset.url} src={asset.url} />;
}
