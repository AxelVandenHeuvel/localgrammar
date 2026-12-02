import Quill, { Delta } from 'quill';

import { type Content, exposeModel, initialContent, mountPoint } from './harness';

const quill = new Quill(mountPoint());

const delta = new Delta();
for (const runs of initialContent()) {
  for (const run of runs) delta.insert(run.text, run.bold ? { bold: true } : {});
  delta.insert('\n');
}
quill.setContents(delta);
// Undo must not be able to remove the initial content.
quill.history.clear();

exposeModel(() => {
  const content: Content = [[]];
  // getContents returns Quill's stored delta. It does not read the DOM.
  for (const { insert, attributes } of quill.getContents().ops) {
    if (typeof insert !== 'string') throw new Error('Unexpected embed in the Quill document');
    insert.split('\n').forEach((text, index) => {
      if (index > 0) content.push([]);
      if (text) content.at(-1)?.push({ text, bold: attributes?.bold === true });
    });
  }
  // A Quill document always ends with a newline, which does not start a new paragraph.
  return content.slice(0, -1);
});
