import { createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditor, Node } from 'slate';
import { withHistory } from 'slate-history';
import { Editable, type RenderLeafProps, Slate, withReact } from 'slate-react';

import { exposeModel, initialContent, mountPoint, type Run } from './harness';

declare module 'slate' {
  interface CustomTypes {
    Text: Run;
  }
}

const editor = withHistory(withReact(createEditor()));

function renderLeaf({ attributes, children, leaf }: RenderLeafProps) {
  return createElement(leaf.bold ? 'strong' : 'span', attributes, children as ReactNode);
}

createRoot(mountPoint()).render(
  createElement(Slate, {
    editor,
    initialValue: initialContent().map((children) => ({ children })),
    children: createElement(Editable, { renderLeaf }),
  }),
);

exposeModel(() =>
  editor.children.map((paragraph) =>
    Array.from(Node.texts(paragraph), ([node]) => ({
      text: node.text,
      bold: node.bold === true,
    })),
  ),
);
