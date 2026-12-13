/**
 * Query runner for the explorer page.
 *
 * Drives one query against the live PIR1/PIR2 servers using the vendored
 * WASM client (DPF or HarmonyPIR) or the hand-rolled OnionPIR TS client.
 * The FrameTap is attached BEFORE the WS connection opens so every frame
 * is captured. The runner returns the captured frame list plus a
 * single-line outcome ("found N UTXOs", "not found", or "error: <msg>").
 */

'use client';

import { loadWasm } from '@/lib/wasm-loader';
import { PIR1_URL, PIR2_URL, HINT_URL, QUERY_URL } from '@/lib/endpoints';
import { ensureOnionWasmFactory } from '@/lib/playground-clients';
import { FrameTap, type CapturedFrame } from './frame-tap';
import { addressToScriptPubKey, scriptKeysForSchema } from '@vendor/web/hash';
import {
  catalogSchemaVersion,
  databaseCatalogFromWasmJson,
  type DatabaseCatalog,
} from '@vendor/web/server-info';
import { OnionPirWebClient } from '@vendor/web/onionpir_client';

// ─── Backend tag ─────────────────────────────────────────────────────────────

export type Backend = 'dpf' | 'harmonypir' | 'onionpir';

// ─── Result ──────────────────────────────────────────────────────────────────

export interface QueryRun {
  /** Captured frames (snapshot at end of run). */
  frames: CapturedFrame[];
  /** Human-readable outcome line for the UI. */
  outcome: string;
  /** True if the query reported "found" — useful for found-vs-not-found diff. */
  found: boolean;
  /** Set when the runner caught an error. Frames are still returned. */
  error?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Convert a Bitcoin address OR a raw scriptPubKey hex into scriptPubKey hex.
 * The PIR key is derived from it once the catalog says which schema database
 * 0 has (`scriptKeyForDb0`): a hash of the script cannot be turned into the
 * other schema's hash, so a bare script hash is not accepted.
 */
export function deriveScriptPubKeyHex(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Empty address / SPK');

  // Try address first.
  const spk = addressToScriptPubKey(trimmed);
  if (spk) return spk;

  // Plain hex: a scriptPubKey.
  if (/^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length % 2 === 0) return trimmed.toLowerCase();

  throw new Error('Not a recognised Bitcoin address or scriptPubKey hex');
}

/** The key the script is looked up under in database 0, and that database's
 * schema: SHA-256 of the scriptPubKey for DB V3, HASH160 for DB V2. */
function scriptKeyForDb0(
  catalog: DatabaseCatalog | null,
  spkHex: string,
): { key: Uint8Array; schema: 2 | 3 } {
  const db = catalog?.databases.find((entry) => entry.dbId === 0);
  if (!db) throw new Error('The server lists no database 0');
  const schema = catalogSchemaVersion(db);
  return { key: scriptKeysForSchema([spkHex], schema)[0], schema };
}

// ─── DPF runner ──────────────────────────────────────────────────────────────

async function runDpf(tap: FrameTap, spkHex: string): Promise<QueryRun> {
  const wasm = await loadWasm();
  const client = new wasm.WasmDpfClient(PIR1_URL, PIR2_URL);
  try {
    // useSecureChannel is enabled by default — the DPF adapter normally
    // calls `upgradeToSecureChannel` after attest. We deliberately skip
    // it here: with the encrypted-channel wrapper the wire is ChaCha20
    // ciphertext (opaque to our wire inspection). To make the invariants
    // observable in the explorer, we leave the channel in cleartext.
    await client.connect();
    const catalog = await client.fetchCatalog();
    const { key, schema } = scriptKeyForDb0(databaseCatalogFromWasmJson(catalog.toJson()), spkHex);
    // `queryBatch` verifies Merkle internally on the wasm-bindgen
    // DPF/Harmony clients — the returned `merkleVerified` is a real verdict.
    // OnionPIR's `queryBatch` does the same (see runOnion below).
    const results = await client.queryBatch(key, 0, schema);
    const found = Array.isArray(results) && results.length > 0 && results[0] !== null;
    let outcome: string;
    if (found) {
      const r = results[0];
      const n = Array.isArray(r?.entries) ? r.entries.length : 0;
      outcome = `Found — ${n} UTXO entry/entries`;
    } else {
      outcome = 'Not found in the main snapshot';
    }
    return { frames: tap.snapshot(), outcome, found };
  } finally {
    try {
      await client.disconnect();
    } catch {
      /* swallow */
    }
    client.free();
  }
}

// ─── HarmonyPIR runner ───────────────────────────────────────────────────────

async function runHarmony(tap: FrameTap, spkHex: string): Promise<QueryRun> {
  const wasm = await loadWasm();
  const client = new wasm.WasmHarmonyClient(HINT_URL, QUERY_URL);
  try {
    // Same channel rationale as DPF — leave cleartext for observability.
    await client.connect();
    const catalog = await client.fetchCatalog();
    const { key, schema } = scriptKeyForDb0(databaseCatalogFromWasmJson(catalog.toJson()), spkHex);
    // The HarmonyPIR client needs main-DB hints before issuing queries.
    // `fetchHintsWithProgress` pulls them; total ≈ index_k + chunk_k = 155.
    try {
      await client.fetchHintsWithProgress(catalog, 0, (_p: unknown) => {});
    } catch (e) {
      // If hint fetch fails (e.g. cached hints already loaded), proceed
      // — the next queryBatch will surface a real error if hints are
      // truly missing.
    }
    // Same Merkle-verifies-inline note as DPF above.
    const results = await client.queryBatch(key, 0, schema);
    const found = Array.isArray(results) && results.length > 0 && results[0] !== null;
    let outcome: string;
    if (found) {
      const r = results[0];
      const n = Array.isArray(r?.entries) ? r.entries.length : 0;
      outcome = `Found — ${n} UTXO entry/entries`;
    } else {
      outcome = 'Not found in the main snapshot';
    }
    return { frames: tap.snapshot(), outcome, found };
  } finally {
    try {
      await client.disconnect();
    } catch {
      /* swallow */
    }
    client.free();
  }
}

// ─── OnionPIR runner ─────────────────────────────────────────────────────────

async function runOnion(tap: FrameTap, spkHex: string): Promise<QueryRun> {
  // OnionPIR uses the hand-rolled TS client (SEAL doesn't compile to
  // wasm32). The .mjs + .wasm artifacts live under public/wasm/; we
  // install the factory via the documented `__onionpirWasmFactory`
  // hook (see lib/playground-clients.ts::ensureOnionWasmFactory) so
  // the URL is basePath-aware and webpack-ignored. OnionPIR only talks
  // to pir1 (Hetzner) per the post-2026-05 fleet split.
  await ensureOnionWasmFactory();
  const client = new OnionPirWebClient({ serverUrl: PIR1_URL });
  try {
    await client.connect();
    const { key } = scriptKeyForDb0(client.getCatalog(), spkHex);
    const results = await client.queryBatch([key], undefined, 0);
    const found = Array.isArray(results) && results.length > 0 && !!results[0];

    // `queryBatch` verifies the per-bin Merkle proofs (the FHE sibling
    // rounds are part of the capture) and each result carries its verdict.
    const verified = results.filter((r): r is NonNullable<typeof r> => !!r);
    const merkleVerdict: 'pass' | 'fail' | 'n/a' =
      verified.length === 0 ? 'n/a' : verified.every((r) => r.merkleVerified === true) ? 'pass' : 'fail';

    const baseOutcome = found
      ? `OnionPIR query completed — entry found`
      : `OnionPIR query completed — entry not found`;
    const outcome =
      merkleVerdict === 'fail'
        ? `${baseOutcome} — Merkle verification FAILED, do not trust`
        : merkleVerdict === 'pass'
          ? `${baseOutcome} — Merkle verified`
          : baseOutcome;
    return {
      frames: tap.snapshot(),
      outcome,
      found,
      error: merkleVerdict === 'fail' ? 'Merkle verification failed' : undefined,
    };
  } finally {
    try {
      client.disconnect();
    } catch {
      /* ignore close errors */
    }
  }
}

// ─── Public entry point ──────────────────────────────────────────────────────

export interface RunOptions {
  backend: Backend;
  input: string;
  /**
   * Optional pre-existing tap. When omitted, a fresh FrameTap is created,
   * attached for the duration of the query, then disposed. When supplied,
   * the runner does NOT attach/detach — the caller manages the tap lifecycle.
   */
  tap?: FrameTap;
}

export async function runQuery(opts: RunOptions): Promise<QueryRun> {
  const { backend, input } = opts;
  let tap = opts.tap ?? null;
  const ownTap = tap === null;
  if (!tap) {
    tap = new FrameTap();
    tap.attach();
  }
  try {
    let spkHex: string;
    try {
      spkHex = deriveScriptPubKeyHex(input);
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      return {
        frames: tap.snapshot(),
        outcome: `Input error: ${msg}`,
        found: false,
        error: msg,
      };
    }

    try {
      if (backend === 'dpf') return await runDpf(tap, spkHex);
      if (backend === 'harmonypir') return await runHarmony(tap, spkHex);
      if (backend === 'onionpir') return await runOnion(tap, spkHex);
      throw new Error(`Unsupported backend: ${backend}`);
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      return { frames: tap.snapshot(), outcome: `Error: ${msg}`, found: false, error: msg };
    }
  } finally {
    if (ownTap) tap.dispose();
  }
}
