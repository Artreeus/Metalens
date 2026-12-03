/**
 * Reader client.
 *
 * Runs ExifReader inside a Web Worker when the environment supports it and
 * falls back to the main thread otherwise. The caller-facing contract is a
 * single function returning the raw expanded tag structure; the UI stays
 * decoupled from ExifReader itself.
 */

import type { RawExpandedTags } from "./normalizer";
import type { WorkerResponse } from "./worker/metadata-worker";

let worker: Worker | null = null;
let workerUnavailable = false;

const pending = new Map<
  string,
  { resolve: (value: RawExpandedTags) => void; reject: (reason: Error) => void }
>();

let requestId = 0;

function createRequestId(): string {
  requestId += 1;
  return `req-${Date.now().toString(36)}-${requestId}`;
}

function markWorkerUnavailable(): void {
  workerUnavailable = true;
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const [, entry] of pending) {
    entry.reject(new Error("Metadata worker terminated unexpectedly."));
  }
  pending.clear();
}

function getWorker(): Worker | null {
  if (workerUnavailable) return null;
  if (worker) return worker;
  try {
    const candidate = new Worker(
      new URL("./worker/metadata-worker.ts", import.meta.url)
    );
    candidate.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const entry = pending.get(event.data.id);
      if (!entry) return;
      pending.delete(event.data.id);
      if (event.data.ok) {
        entry.resolve(event.data.result as RawExpandedTags);
      } else {
        entry.reject(
          new Error(event.data.error || "Metadata parsing failed in worker.")
        );
      }
    };
    candidate.onerror = () => {
      markWorkerUnavailable();
    };
    worker = candidate;
    return candidate;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

async function loadOnMainThread(
  buffer: ArrayBuffer
): Promise<RawExpandedTags> {
  const ExifReader = (await import("exifreader")).default;
  return ExifReader.load(buffer, {
    expanded: true,
    includeUnknown: false,
  }) as unknown as RawExpandedTags;
}

export function isWorkerSupported(): boolean {
  return !workerUnavailable;
}

/**
 * Extract raw metadata from an ArrayBuffer. The buffer is copied before
 * being handed to the worker, so the caller's buffer stays valid even if
 * the worker path fails midway.
 */
export async function extractRawMetadata(
  buffer: ArrayBuffer
): Promise<RawExpandedTags> {
  const candidate = getWorker();
  if (candidate) {
    const id = createRequestId();
    // Copy the buffer: posting it would detach the caller's copy.
    const copy = buffer.slice(0);
    return new Promise<RawExpandedTags>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        candidate.postMessage({ id, buffer: copy }, [copy]);
      } catch (error) {
        pending.delete(id);
        reject(
          error instanceof Error
            ? error
            : new Error("Failed to post buffer to metadata worker.")
        );
      }
    });
  }
  return loadOnMainThread(buffer);
}
