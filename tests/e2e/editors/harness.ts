export interface Run {
  text: string;
  bold?: boolean;
}

/** A document as paragraphs of formatted text, independent of any editor. */
export type Content = Run[][];

/** Reads the initial content that the spec puts in the page. */
export function initialContent(): Content {
  return JSON.parse(document.querySelector('#content')?.textContent ?? '') as Content;
}

export function mountPoint(): HTMLElement {
  const element = document.querySelector<HTMLElement>('#editor');
  if (!element) throw new Error('The page has no #editor element');
  return element;
}

export function plainText(content: Content): string {
  return content.map((runs) => runs.map((run) => run.text).join('')).join('\n');
}

/** Lets the spec read the document. `read` must use the editor's own state, never the DOM. */
export function exposeModel(read: () => Content): void {
  Object.assign(window, {
    getModelText: () => plainText(read()),
    getModelBold: () =>
      read()
        .flat()
        .filter((run) => run.bold)
        .map((run) => run.text)
        .join(''),
  });
}
