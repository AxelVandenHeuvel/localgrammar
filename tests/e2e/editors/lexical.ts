import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { registerRichText } from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  createEditor,
  HISTORY_MERGE_TAG,
} from 'lexical';

import { exposeModel, initialContent, mountPoint } from './harness';

const root = document.createElement('div');
root.contentEditable = 'true';
mountPoint().append(root);

const editor = createEditor({
  onError: (error) => {
    throw error;
  },
});
editor.setRootElement(root);
registerRichText(editor);
registerHistory(editor, createEmptyHistoryState(), 300);

editor.update(
  () => {
    const paragraphs = initialContent().map((runs) =>
      $createParagraphNode().append(
        ...runs.map((run) => {
          const node = $createTextNode(run.text);
          return run.bold ? node.toggleFormat('bold') : node;
        }),
      ),
    );
    $getRoot().append(...paragraphs);
  },
  // Undo must not be able to remove the initial content.
  { discrete: true, tag: HISTORY_MERGE_TAG },
);

exposeModel(() =>
  editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .filter($isElementNode)
      .map((paragraph) =>
        paragraph
          .getAllTextNodes()
          .map((node) => ({ text: node.getTextContent(), bold: node.hasFormat('bold') })),
      ),
  ),
);
