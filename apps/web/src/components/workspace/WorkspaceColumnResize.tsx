import { RightPanelResizeHandle } from "../preview/RightPanelResizeHandle";
import type { useResizableWidth } from "~/hooks/useResizableWidth";

/** Both project rails resize into the document stage; arrow keys move the physical divider. */
export function WorkspaceColumnResize(props: {
  panel: ReturnType<typeof useResizableWidth>;
  edge: "left" | "right";
  min: number;
  max: number;
  label: string;
}) {
  const { panel, edge, min, max } = props;
  return (
    <RightPanelResizeHandle
      handlers={panel.handlers}
      className={edge === "right" ? "left-auto right-0" : ""}
      label={props.label}
      aria-valuenow={panel.width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step = edge === "right" ? 16 : -16;
        const widths: Record<string, number> = {
          ArrowLeft: panel.width - step,
          ArrowRight: panel.width + step,
          Home: min,
          End: max,
        };
        const width = widths[event.key];
        if (width === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        panel.setWidth(width);
      }}
    />
  );
}
