import { useGT } from "gt-react";
import { AppWindow } from "lucide-react";
import { createContext } from "react";
import { createPortal } from "react-dom";
import { Button } from "../ui/button";

export const WorkspaceBrowserHost = createContext<{
  button: HTMLElement | null;
  panel: HTMLElement | null;
} | null>(null);

export function WorkspaceBrowserButton(props: {
  host: HTMLElement;
  open: boolean;
  onClick: () => void;
}) {
  const gt = useGT();
  return createPortal(
    <Button
      size="xs"
      variant={props.open ? "secondary" : "ghost"}
      aria-pressed={props.open}
      onClick={props.onClick}
    >
      <AppWindow />
      {gt`Browser`}
    </Button>,
    props.host,
  );
}
