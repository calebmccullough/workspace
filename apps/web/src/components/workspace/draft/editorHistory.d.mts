export function attachEditorHistory(
  editor: HTMLElement,
  onChange: () => void,
): {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  reset(): void;
  undo(): void;
  redo(): void;
  transact(operation: () => void): void;
};
