'use client';

/**
 * Ambient declarations fed to Monaco via `addExtraLib` so the editor offers
 * completion + signature help for the injected SDK modules and stops marking
 * the snippet's imports as unresolved.
 *
 * These mirror the real vendor shapes closely enough for editing but are NOT
 * the source of truth — that's `vendor/pir-sdk-wasm/pir_sdk_wasm.d.ts` and
 * `vendor/bitcoinpir-web/*`. Members the snippets actually use are typed;
 * inspector-path getters that return loosely-typed JSON upstream are typed as
 * `any` to match.
 */
export const SDK_AMBIENT_DTS = `
declare module 'pir-sdk-wasm' {
  export interface WasmAttestVerification {
    readonly sevStatus: string;
    readonly serverStaticPub: Uint8Array;
    readonly serverStaticPubHex: string;
    readonly binarySha256Hex: string;
    readonly gitRev: string;
    readonly launchMeasurementHex: string;
    readonly hasVcekChain: boolean;
    /** Validate the AMD VCEK certificate chain against a pinned ARK fingerprint. */
    verifyVcekChain(expectedArkFingerprint: Uint8Array): void;
    free(): void;
  }
  /** Operator-signed identity bundle (REQ_ANNOUNCE); check it with gateOperatorIdentity. */
  export interface WasmAnnounceVerification {
    readonly serverId: string;
    readonly binarySha256Hex: string;
    free(): void;
  }
  export class WasmQueryResult {
    readonly entryCount: number;
    readonly totalBalance: bigint;
    readonly isWhale: boolean;
    /** This result's own Merkle verdict (not-found results: the absence proof's). */
    readonly merkleVerified: boolean;
    /** UTXO at index as JSON: { txid, vout, amountSats }. */
    getEntry(index: number): any;
    toJson(): any;
    free(): void;
  }
  /** (credits) => presentation worth at least \`credits\`, or null (empty wallet). */
  export type CreditProvider = (credits: number) =>
    { kind: number; payload: Uint8Array; credits: number } | null;
  export class WasmDpfClient {
    constructor(server0Url: string, server1Url: string);
    connect(): Promise<void>;
    attest(serverIndex: number): Promise<WasmAttestVerification>;
    upgradeToSecureChannel(pub0: Uint8Array, pub1: Uint8Array): Promise<void>;
    announce(serverIndex: number): Promise<WasmAnnounceVerification>;
    /** After the sealed channel: 'not-enabled' | 'not-required' | 'required' | 'best-effort'. */
    enableCredits(serverIndex: number, provider: CreditProvider): Promise<string>;
    /** \`toJson().databases[i].schemaVersion\`: 3 = 32-byte SHA-256 keys (DB V3), 2 = 20-byte HASH160. */
    fetchCatalog(): Promise<any>;
    /** Query + per-bucket Merkle verification; each result reports \`merkleVerified\`.
     * \`scriptKeys\`: the keys back to back, in the schema of the database. */
    queryBatchVerified(scriptKeys: Uint8Array, dbId: number, schemaVersion?: number): Promise<WasmQueryResult[]>;
    queryBatch(scriptKeys: Uint8Array, dbId: number, schemaVersion?: number): Promise<any>;
    disconnect(): Promise<void>;
    free(): void;
  }
  export class WasmHarmonyClient {
    constructor(hintServerUrl: string, queryServerUrl: string);
    connect(): Promise<void>;
    attest(serverIndex: number): Promise<WasmAttestVerification>;
    upgradeToSecureChannel(hintPub: Uint8Array, queryPub: Uint8Array): Promise<void>;
    announce(serverIndex: number): Promise<WasmAnnounceVerification>;
    enableCredits(serverIndex: number, provider: CreditProvider): Promise<string>;
    fetchCatalog(): Promise<any>;
    fetchHintsWithProgress(catalog: any, dbId: number, progress: (p: any) => void): Promise<void>;
    saveHints(): any;
    /** Fetches hints on first use; query + Merkle verification, reported per result. */
    queryBatchVerified(scriptKeys: Uint8Array, dbId: number, schemaVersion?: number): Promise<WasmQueryResult[]>;
    queryBatch(scriptKeys: Uint8Array, dbId: number, schemaVersion?: number): Promise<any>;
    disconnect(): Promise<void>;
    free(): void;
  }
  export class WasmOramClient {
    constructor(serverUrl: string);
    connect(): Promise<void>;
    attest(): Promise<WasmAttestVerification>;
    upgradeToSecureChannel(serverStaticPub: Uint8Array): Promise<void>;
    enableCredits(provider: CreditProvider): Promise<string>;
    fetchCatalog(): Promise<any>;
    disconnect(): Promise<void>;
    free(): void;
  }
  /** No-op in the playground (the runtime is already initialised). */
  export default function init(): Promise<unknown>;
}

declare module 'bitcoin-pir-web' {
  export interface UtxoEntry { txid: Uint8Array; vout: number; amount: number | bigint; }
  export interface QueryResult { totalSats: bigint; entries: UtxoEntry[]; isWhale?: boolean; merkleVerified?: boolean; }
  export interface ProductionProviderPin {
    endpoint: string;
    serverPin: { binarySha256Hex?: string; transitionBinarySha256Hex?: string; measurementHex?: string };
    operatorPubkey: Uint8Array;
    expectedArkFingerprint: Uint8Array | null;
  }
  export const PIR1_PROVIDER: ProductionProviderPin;
  export const PIR2_PROVIDER: ProductionProviderPin;
  /** Direct ORAM host (VPSBG, AMD Milan SEV-SNP); null if Direct ORAM is paused. */
  export const ORAM_PROVIDER: ProductionProviderPin | null;
  export const ORAM_PAUSED_MESSAGE: string;
  /** The production Direct ORAM request shape (25 padded slots). */
  export const PRODUCTION_ORAM_BATCH_PLANNER: Readonly<Record<string, number>>;
  export interface OperatorIdentity {
    state: 'not-checked' | 'unconfigured' | 'verified' | 'unverified' | 'error';
    serverId?: string;
    binarySha256Hex?: string;
    error?: string;
  }
  /** Pin the operator key, bind the announce to the attested channel key, check freshness. */
  export function gateOperatorIdentity(
    v: import('pir-sdk-wasm').WasmAnnounceVerification,
    pinnedOperatorPubkey: Uint8Array,
    expectedChannelPub: Uint8Array,
    nowUnixSeconds: bigint,
    maxAgeSeconds?: bigint,
  ): OperatorIdentity;
  export const PRODUCTION_ISSUER_URL: string;
  export interface CreditEnablement { state: 'not-enabled' | 'not-required' | 'required' | 'best-effort' | 'api-key' | 'error'; error?: string; }
  export class OramPirClientAdapter {
    constructor(config: {
      serverUrl: string;
      expectedArkFingerprint?: Uint8Array | null;
      expectedServerPin?: unknown;
      pinnedOperatorPubkey?: Uint8Array;
      databaseProofPins?: unknown[];
      batchPlanner?: Readonly<Record<string, number>>;
      creditProvider?: (credits: number) => unknown;
      onCredits?: (status: CreditEnablement) => void;
      [k: string]: unknown;
    });
    readonly attestation: { state: string; [k: string]: unknown };
    readonly operatorIdentity: { state: string; [k: string]: unknown };
    connect(): Promise<void>;
    getDatabaseProofStatus(dbId: number): { state: string } | undefined;
    /** The server's databases, once connected. */
    getCatalog(): { databases: DatabaseCatalogEntry[] } | null;
    queryBatch(scriptKeys: Uint8Array[], onProgress?: unknown, dbId?: number): Promise<(QueryResult | null)[]>;
    disconnect(): void;
  }
  /** Credits wallet (see /docs/sdk/payments). */
  export class IssuerClient { constructor(baseUrl: string); info(): Promise<any>; }
  export class CashuStore { constructor(); balance(): number; }
  export class CashuWallet {
    present(credits: number): { kind: number; payload: Uint8Array; credits: number } | null;
    reconcile(): Promise<{ returned: number; spent: number }>;
  }
  export function openCashuWallet(store: CashuStore): Promise<CashuWallet>;
  export function topUpFromMint(issuer: IssuerClient, store: CashuStore, sat: number, hooks?: any): Promise<number>;
  export function topUpX402(issuer: IssuerClient, store: CashuStore, sat: number, hooks?: any): Promise<number>;
  /** Mainnet address -> scriptPubKey hex (with opcodes), or null if undecodable. */
  export function addressToScriptPubKey(address: string): string | null;
  /** A database of a server's catalog. */
  export interface DatabaseCatalogEntry { dbId: number; name: string; height: number; schemaVersion?: 2 | 3; [k: string]: unknown }
  /** The schema of a database: 3 = keyed by SHA-256(scriptPubKey), 2 = by HASH160. */
  export function catalogSchemaVersion(db: DatabaseCatalogEntry): 2 | 3;
  /** scriptPubKey hex -> PIR query keys of that schema (32 bytes for 3, 20 for 2). */
  export function scriptKeysForSchema(spkHexes: string[], schemaVersion: 2 | 3): Uint8Array[];
  /** SHA-256(scriptPubKey) — the 32-byte query key of a DB V3 database. */
  export function scriptHashV3(scriptPubKey: Uint8Array): Uint8Array;
  /** HASH160(scriptPubKey) — the 20-byte query key of a DB V2 database. */
  export function scriptHash(scriptPubKey: Uint8Array): Uint8Array;
  export function hexToBytes(hex: string): Uint8Array;
  export function bytesToHex(bytes: Uint8Array): string;
}

declare module 'bitcoin-pir-web/attest-pin' {
  export interface ServerAttestPin {
    binarySha256Hex?: string;
    /** A second accepted binary while a node without a TEE switches builds. */
    transitionBinarySha256Hex?: string;
    measurementHex?: string;
    [k: string]: unknown;
  }
  /** Whether a reported binary hash satisfies the pin: the pinned build, or the transition build while one is set. */
  export function pinAcceptsBinary(
    pin: { binarySha256Hex?: string; transitionBinarySha256Hex?: string },
    binarySha256Hex: string,
  ): boolean;
  export const AMD_TURIN_ARK_FINGERPRINT: Uint8Array;
  /** The ARK of the Direct ORAM host's generation (Milan). */
  export const AMD_MILAN_ARK_FINGERPRINT: Uint8Array;
  export const PIR1_PIN: ServerAttestPin;
  /** The pir2 slot since 2026-10-02 (MacBook, no TEE): binary pin only. */
  export const PIR2_MACBOOK_PIN: ServerAttestPin;
  /** The Direct ORAM TEE host (VPSBG, AMD Milan): SEV-SNP MEASUREMENT + binary. */
  export const PIR2_TIER3_PIN: ServerAttestPin;
  export const PRODUCTION_ORAM_DB_PROOF_V2_PINS: unknown[];
}

declare module 'bitcoin-pir-web/onionpir_client' {
  export interface OnionUtxoEntry { txid: Uint8Array; vout: number; amount: number | bigint; }
  export interface OnionQueryResult { totalSats: bigint; entries: OnionUtxoEntry[]; isWhale?: boolean; merkleVerified?: boolean; }
  export class OnionPirWebClient {
    constructor(opts: {
      serverUrl: string;
      expectedServerPin?: unknown;
      pinnedOperatorPubkey?: Uint8Array;
      onAttestation?: (status: { state: string; [k: string]: unknown }) => void;
      onOperatorIdentity?: (status: { state: string; [k: string]: unknown }) => void;
      creditProvider?: (credits: number) => unknown;
      onCredits?: (status: { state: string; error?: string }) => void;
      [k: string]: unknown;
    });
    connect(): Promise<void>;
    /** Verifies the per-bin Merkle proofs before it returns; see \`merkleVerified\`. */
    /** The server's databases, once connected. */
    getCatalog(): { databases: import('bitcoin-pir-web').DatabaseCatalogEntry[] } | null;
    queryBatch(scriptKeys: Uint8Array[]): Promise<(OnionQueryResult | null)[]>;
    disconnect(): void;
  }
}
`;
