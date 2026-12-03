/**
 * Metadata extraction worker.
 *
 * Keeps ExifReader parsing off the main thread so large files never block
 * the UI. Receives a copied ArrayBuffer (the caller keeps its own) and
 * responds with the raw expanded tag structure for normalization.
 */

import ExifReader from "exifreader";
import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";

export interface WorkerRequest {
  id: string;
  buffer: ArrayBuffer;
}

export interface WorkerResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

// Worker scopes have no global DOMParser, which ExifReader needs for XMP.
const xmlParser = new DOMParser({ onError: onErrorStopParsing });

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, buffer } = event.data;
  try {
    const result = ExifReader.load(buffer, {
      expanded: true,
      includeUnknown: false,
      domParser: xmlParser,
    });
    const response: WorkerResponse = { id, ok: true, result };
    self.postMessage(response);
  } catch (error) {
    const response: WorkerResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
