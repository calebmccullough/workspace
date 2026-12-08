/** A Scoop draft page retains the original spelling and spacing of untouched Markdown blocks. */
export class MarkdownPage {
  constructor(element: HTMLElement);
  load(markdown: string): void;
  text(): string;
}
