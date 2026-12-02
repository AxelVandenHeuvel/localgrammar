import { type ChangeEvent, createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { exposeModel, initialContent, mountPoint, plainText } from './harness';

function ControlledTextarea() {
  const [value, setValue] = useState(() => plainText(initialContent()));
  useEffect(() => {
    exposeModel(() => value.split('\n').map((text) => [{ text }]));
  }, [value]);
  return createElement('textarea', {
    value,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
      setValue(event.target.value);
    },
  });
}

createRoot(mountPoint()).render(createElement(ControlledTextarea));
