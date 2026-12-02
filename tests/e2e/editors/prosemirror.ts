import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { schema } from 'prosemirror-schema-basic';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

import { exposeModel, initialContent, mountPoint, type Run } from './harness';

const doc = schema.node(
  'doc',
  null,
  initialContent().map((runs) =>
    schema.node(
      'paragraph',
      null,
      runs.map((run) => schema.text(run.text, run.bold ? [schema.mark('strong')] : [])),
    ),
  ),
);

const view = new EditorView(mountPoint(), {
  state: EditorState.create({
    doc,
    plugins: [history(), keymap({ 'Mod-z': undo, 'Shift-Mod-z': redo }), keymap(baseKeymap)],
  }),
});

exposeModel(() =>
  view.state.doc.children.map((paragraph) =>
    paragraph.children.map((node): Run => ({
      text: node.textContent,
      bold: schema.marks.strong.isInSet(node.marks) !== undefined,
    })),
  ),
);
