import { T, useGT } from "gt-react";
import { Bold, Italic, Redo2, Undo2 } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useStableCallback } from "~/hooks/useStableCallback";
import { createDraftSurface, draftWebAddress } from "./draftSurface";
import "./draft.css";

type Surface = ReturnType<typeof createDraftSurface>;

export default function WorkspaceDraftEditor({
  contents,
  editable,
  active = false,
  pending,
  onChange,
}: {
  contents: string;
  editable: boolean;
  active?: boolean | undefined;
  pending: boolean;
  onChange: (value: string) => void;
}) {
  const gt = useGT();
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<Surface | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const [editingLink, setEditingLink] = useState(false);
  const [format, setFormat] = useState<ReturnType<Surface["state"]> | null>(null);
  const addressId = useId();
  const linkTitleId = useId();
  const openLink = useStableCallback((href: string) => {
    if (!dialog.current || !address.current || !editable) return;
    setInvalid(false);
    setEditingLink(Boolean(href));
    address.current.value = href;
    dialog.current.showModal();
    address.current.focus();
    address.current.select();
  });
  const handleChange = useStableCallback((markdown: string) => {
    if (editable) onChange(markdown);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the rich editor owns its DOM, native selection and history for the lifetime of this tab.
  useLayoutEffect(() => {
    if (!host.current) return;
    const draft = createDraftSurface(host.current, {
      change: handleChange,
      link: openLink,
      selection: () => setFormat(draft.state()),
    });
    surface.current = draft;
    return () => {
      surface.current = null;
      draft.destroy();
    };
  }, [handleChange, openLink]);
  const ariaLabel = gt`Draft text`;
  const placeholder = gt`Start writing…`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronize disk changes, labels and write permissions with the imperative editing surface.
  useLayoutEffect(() => {
    const draft = surface.current;
    if (!draft) return;
    draft.element.setAttribute("aria-label", ariaLabel);
    draft.element.contentEditable = String(editable);
    draft.element.setAttribute("aria-readonly", String(!editable));
    draft.element.dataset.placeholder = placeholder;
    draft.load(contents);
  }, [ariaLabel, contents, editable, placeholder]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- selecting a draft should place the caret on its page, without taking focus from the source during later disk updates.
  useLayoutEffect(() => {
    if (active && editable && !document.querySelector("dialog[open]")) surface.current?.focus();
  }, [active, editable]);

  function finishLink(value: string) {
    const url = value === "" ? "" : draftWebAddress(value);
    if (url === null) {
      setInvalid(true);
      address.current?.focus();
      return;
    }
    dialog.current?.close();
    surface.current?.applyLink(url);
  }

  // Count the visible words, excluding link destinations and Markdown punctuation.
  const words = contents
    .replace(/\]\((?:<[^>]*>|[^)\s]*)[^)]*\)/gu, "] ")
    .replace(/<\/?[a-z][^>]*>/giu, " ")
    .split(/\s+/u)
    .filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" aria-label={gt`Draft`}>
      {editable && (
        <div
          role="toolbar"
          aria-label={gt`Writing tools`}
          className="mx-auto mt-3 flex max-w-full shrink-0 flex-wrap items-center justify-center gap-0.5 rounded-lg border bg-background px-1 py-1"
        >
          {(
            [
              ["bold", gt`Bold`, Bold],
              ["italic", gt`Italic`, Italic],
              ["heading", gt`Heading`, gt`Heading`],
              ["list", gt`List`, gt`List`],
              ["quote", gt`Quote`, gt`Quote`],
              ["link", gt`Link`, gt`Link`],
              ["undo", gt`Undo`, Undo2],
              ["redo", gt`Redo`, Redo2],
            ] as const
          ).map(([tool, label, Content]) => (
            <Button
              key={tool}
              type="button"
              size={typeof Content === "string" ? "xs" : "icon-xs"}
              variant={tool !== "undo" && tool !== "redo" && format?.[tool] ? "secondary" : "ghost"}
              title={label}
              aria-label={label}
              aria-pressed={
                tool === "undo" || tool === "redo" ? undefined : (format?.[tool] ?? false)
              }
              disabled={(tool === "undo" || tool === "redo") && !format?.[tool]}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                tool === "link" ? surface.current?.openLink() : surface.current?.format(tool)
              }
            >
              {typeof Content === "string" ? Content : <Content />}
            </Button>
          ))}
        </div>
      )}
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto">
        <div ref={host} className="mx-auto w-full max-w-[72ch] px-5 pb-16 pt-12 sm:px-9" />
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t px-4 py-1.5 text-xs text-muted-foreground">
        <span>{words === 1 ? gt`1 word` : gt`${{ words }} words`}</span>
        <span role="status">{editable ? (pending ? gt`Saving…` : gt`Saved`) : gt`Read only`}</span>
      </footer>
      <dialog
        ref={dialog}
        aria-labelledby={linkTitleId}
        className="fixed inset-0 m-auto w-[min(26rem,calc(100%-2rem))] rounded-xl border bg-popover p-5 text-popover-foreground shadow-xl backdrop:bg-black/25"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = address.current?.value.trim() ?? "";
            if (!value) {
              setInvalid(true);
              return;
            }
            finishLink(value);
          }}
        >
          <h3 id={linkTitleId} className="mb-4 text-base font-semibold">
            {editingLink ? gt`Edit link` : gt`Insert link`}
          </h3>
          <label htmlFor={addressId} className="mb-1 block text-sm">
            <T>URL</T>
          </label>
          <Input
            ref={address}
            id={addressId}
            type="text"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            aria-invalid={invalid}
            onChange={() => setInvalid(false)}
          />
          {invalid && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              <T>Enter an http or https web address.</T>
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            {editingLink && (
              <Button
                size="sm"
                type="button"
                variant="ghost"
                className="me-auto"
                onClick={() => finishLink("")}
              >
                <T>Remove link</T>
              </Button>
            )}
            <Button
              size="sm"
              type="button"
              variant="outline"
              onClick={() => dialog.current?.close()}
            >
              <T>Cancel</T>
            </Button>
            <Button size="sm" type="submit">
              {editingLink ? gt`Save link` : gt`Insert link`}
            </Button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
