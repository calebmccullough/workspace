import type { EnvironmentId } from "@t3tools/contracts";
import DOMPurify from "dompurify";
import { T, useGT, useMessages } from "gt-react";
import { Download, FolderInput } from "lucide-react";
import { useRef, useState } from "react";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "~/components/ComposerPromptEditorTiptap";
import type { ComposerDraftContextRecords } from "~/components/composerContextPresentation";
import { AttachmentFilePreview } from "~/components/files/AttachmentFilePreview";
import { changeFileSaveSession, useFileSaveSession } from "~/components/files/fileSaveSessions";
import {
  setProjectFileQueryData,
  useProjectFileQuery,
} from "~/components/files/projectFilesQueryState";
import { useFileDownload } from "~/components/files/useFileDownload";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { useStableCallback } from "~/hooks/useStableCallback";

const emptyContexts: ComposerDraftContextRecords = new Map();
const noSkills: [] = [];
const noPasteOverride = () => {};

interface FileProps {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly path: string;
  readonly revision: string;
  readonly canWrite: boolean;
}

function DraftEditor(props: FileProps & { contents: string; editable: boolean }) {
  const gt = useGT();
  const target = { environmentId: props.environmentId, cwd: props.cwd, relativePath: props.path };
  const [pending, setPending] = useState(false);
  const [cursor, setCursor] = useState(0);
  const editor = useRef<ComposerPromptEditorHandle>(null);
  const updatePending = useStableCallback((_path: string, value: boolean) => setPending(value));
  useFileSaveSession(target, updatePending);
  const change = (text: string) => {
    if (!props.editable) return;
    setProjectFileQueryData(target.environmentId, target.cwd, target.relativePath, text);
    changeFileSaveSession(target, text);
  };
  return (
    <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[48rem] px-5 py-6 sm:px-8">
        {pending && (
          <p role="status" className="mb-2 text-xs text-muted-foreground">
            <T>Saving…</T>
          </p>
        )}
        <ComposerPromptEditorTiptap
          draftKey={props.path}
          editorRef={editor}
          value={props.contents}
          cursor={cursor}
          contextRecords={emptyContexts}
          skills={noSkills}
          richTextEnabled={/\.(md|markdown)$/i.test(props.path)}
          literalText={!/\.(md|markdown)$/i.test(props.path)}
          disabled={!props.editable}
          ariaLabel={gt`Draft text`}
          placeholder={gt`Start writing…`}
          className="m-0 min-h-56 max-h-none overflow-visible text-base leading-7"
          onPaste={noPasteOverride}
          onChange={(value, nextCursor, _expanded, _adjacent, _records, textChanged) => {
            setCursor(nextCursor);
            if (textChanged) change(value);
          }}
        />
      </div>
    </div>
  );
}

function TextDocument(props: FileProps & { html: boolean; showSource: boolean }) {
  const query = useProjectFileQuery(
    props.environmentId,
    props.cwd,
    props.path,
    true,
    useMessages(),
    props.revision,
  );
  if (query.error)
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        {query.error}
      </p>
    );
  if (!query.data)
    return (
      <p className="p-5 text-sm">
        <T>Loading…</T>
      </p>
    );
  if (query.data.truncated)
    return (
      <p className="p-5 text-sm">
        <T>This file exceeds the editor’s 1 MiB limit. Download it to open the full file.</T>
      </p>
    );
  if (!props.html)
    return (
      <DraftEditor
        {...props}
        contents={query.data.contents}
        editable={props.canWrite && !query.data.readOnly}
      />
    );
  if (props.showSource)
    return <pre className="min-h-0 flex-1 overflow-auto p-5 text-xs">{query.data.contents}</pre>;
  const interactive = props.path.startsWith("artifacts/") && !query.data.readOnly;
  const policy =
    "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; script-src " +
    (interactive ? "'unsafe-inline'" : "'none'");
  const srcDoc =
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    (interactive
      ? query.data.contents
      : DOMPurify.sanitize(query.data.contents, {
          WHOLE_DOCUMENT: true,
          FORBID_TAGS: ["base", "link", "meta", "form", "iframe", "object", "embed"],
        }));
  return (
    <iframe
      title={props.path}
      className="min-h-0 w-full flex-1 border-0 bg-white"
      sandbox={interactive ? "allow-scripts" : ""}
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
    />
  );
}

type Bucket = "docs" | "sources" | "artifacts";
export default function WorkspaceFileStage(
  props: FileProps & {
    readonly onMove: (destination: Bucket) => void;
    readonly bucketNames: Record<Bucket, string>;
  },
) {
  const gt = useGT();
  const [showSource, setSource] = useState(false);
  const download = useFileDownload(props.environmentId);
  const html = /\.html?$/i.test(props.path);
  const draft = props.path.startsWith("docs/") && /\.(md|markdown|txt)$/i.test(props.path);
  const name = props.path.split("/").at(-1) || props.path;
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-1.5 border-b px-3">
        <h3 className="min-w-0 grow truncate text-sm font-medium">{name}</h3>
        {html && (
          <Button
            size="xs"
            variant="ghost"
            aria-pressed={showSource}
            onClick={() => setSource(!showSource)}
          >
            {showSource ? gt`Preview` : gt`HTML source`}
          </Button>
        )}
        {props.canWrite && (
          <Menu>
            <MenuTrigger
              render={<Button size="icon-xs" variant="ghost" aria-label={gt`Move file`} />}
            >
              <FolderInput />
            </MenuTrigger>
            <MenuPopup align="end">
              {(["docs", "sources", "artifacts"] as const)
                .filter((key) => !props.path.startsWith(key + "/"))
                .map((key) => (
                  <MenuItem
                    key={key}
                    onClick={() => props.onMove(key)}
                  >{gt`Move to ${props.bucketNames[key]}`}</MenuItem>
                ))}
            </MenuPopup>
          </Menu>
        )}
        {download && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Download file`}
            onClick={() => download(props.cwd, props.path)}
          >
            <Download />
          </Button>
        )}
      </header>
      {draft || html ? (
        <TextDocument {...props} html={html} showSource={showSource} />
      ) : (
        <AttachmentFilePreview
          key={props.revision}
          name={name}
          mimeType="application/octet-stream"
          sizeBytes={0}
          asset={{
            environmentId: props.environmentId,
            resource: { _tag: "draft-workspace-file", cwd: props.cwd, path: props.path },
          }}
        />
      )}
    </div>
  );
}
