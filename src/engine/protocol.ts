/**
 * Message shapes exchanged between extension contexts.
 *
 * Flow: a caller (content script or popup) sends a {@link CheckRequest} to the service worker,
 * which makes sure the offscreen engine host exists and forwards it as an {@link OffscreenCheckRequest}.
 * The offscreen document hands the text to a dedicated worker that runs the engine.
 */
import type { Issue } from './types';

/** Sent by any caller to the service worker. */
export interface CheckRequest {
  type: 'check';
  text: string;
}

/** Sent by the service worker to the offscreen document. */
export interface OffscreenCheckRequest {
  target: 'offscreen';
  type: 'check';
  text: string;
}

export type CheckResponse = { ok: true; issues: Issue[] } | { ok: false; error: string };

/** Sent by the offscreen document to the engine worker. */
export interface WorkerRequest {
  id: number;
  text: string;
}

/** Sent by the engine worker back to the offscreen document. */
export type WorkerResponse = { id: number } & CheckResponse;

export function isCheckRequest(message: unknown): message is CheckRequest {
  return (
    typeof message === 'object' &&
    message !== null &&
    !('target' in message) &&
    (message as { type?: unknown }).type === 'check' &&
    typeof (message as { text?: unknown }).text === 'string'
  );
}

export function isOffscreenCheckRequest(message: unknown): message is OffscreenCheckRequest {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { target?: unknown }).target === 'offscreen' &&
    (message as { type?: unknown }).type === 'check' &&
    typeof (message as { text?: unknown }).text === 'string'
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
