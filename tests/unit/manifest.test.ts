import type { ConfigEnv, UserManifest } from 'wxt';
import { describe, expect, it } from 'vitest';

import config from '../../wxt.config';

async function manifestFor(command: ConfigEnv['command']): Promise<UserManifest> {
  const { manifest } = config;
  if (typeof manifest !== 'function') throw new Error('Expected a manifest function');
  return manifest({ command, mode: '', browser: 'chrome', manifestVersion: 3 });
}

function extensionPagesCsp(manifest: UserManifest): string {
  const csp = manifest.content_security_policy;
  if (typeof csp !== 'object' || typeof csp.extension_pages !== 'string') {
    throw new Error('Expected an extension_pages CSP');
  }
  return csp.extension_pages;
}

describe('manifest content security policy', () => {
  it('blocks all network access in production builds', async () => {
    const csp = extensionPagesCsp(await manifestFor('build'));
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain('localhost');
  });

  it('allows only the local dev server during development', async () => {
    const csp = extensionPagesCsp(await manifestFor('serve'));
    expect(csp).toContain("connect-src 'self' http://localhost:3000 ws://localhost:3000");
  });
});

describe('manifest permissions', () => {
  it('asks only for the engine host and local settings', async () => {
    expect((await manifestFor('build')).permissions).toEqual(['offscreen', 'storage']);
  });
});
