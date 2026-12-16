/**
 * Entry point for the Edge Function bundle (scripts/sync-edge-shared.ts).
 * Everything the Deno wrapper needs comes through here, so the parser and the
 * handler have exactly one source: this folder.
 */
export { handleIngest, sha256Hex } from "./ingest/handler";
export type { IngestStore, TransactionRow, UnparsedRow, TokenCheck, IngestResponse } from "./ingest/handler";
export { INGEST_RATE_LIMIT_PER_HOUR } from "./constants";
