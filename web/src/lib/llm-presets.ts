// Vendor presets for the model profile form (System -> LLM): OpenRouter and
// Z.AI. Like the "Custom OpenAI-compatible" preset, a vendor preset is UI-only:
// it selects an existing wire format and fills in the vendor's endpoint, so no
// wire format or schema changes and nothing new is stored. Reopening a saved
// profile re-derives the preset from its format and base URL.
//
// This module has no imports on purpose: the node:test suite loads it straight
// from Node, which needs every import to carry a file extension.

/** Value of the OpenRouter preset entry in the format selector. Never sent to the API. */
export const OPENROUTER_PRESET = "openrouter";
/** Value of the Z.AI preset entry in the format selector. Never sent to the API. */
export const ZAI_PRESET = "zai";

export type LLMVendorPreset = typeof OPENROUTER_PRESET | typeof ZAI_PRESET;

export interface LLMVendorPresetDef {
  /** The wire format the preset selects. */
  format: "openai" | "anthropic";
  /** The vendor's endpoint for that format; the provider appends its own path. */
  baseURL: string;
  /** Lowercase host that identifies the vendor when a saved profile reopens. */
  host: string;
  /** API Key field placeholder for the vendor. */
  keyPlaceholder: string;
  /** Suggested profile name, applied only while the Name field is still empty. */
  suggestedName: string;
  /** Model prefilled with the preset; absent = the operator picks the model. */
  defaultModel?: string;
}

export const LLM_VENDOR_PRESETS: Record<LLMVendorPreset, LLMVendorPresetDef> = {
  [OPENROUTER_PRESET]: {
    // Chat Completions: the provider appends /chat/completions and lists models at /models.
    format: "openai",
    baseURL: "https://openrouter.ai/api/v1",
    host: "openrouter.ai",
    keyPlaceholder: "sk-or-v1-…",
    suggestedName: "OpenRouter",
  },
  [ZAI_PRESET]: {
    // The Anthropic-compatible endpoint the GLM Coding Plan documents for
    // Claude-Code-style agents; the provider appends /v1/messages. The Coding
    // Plan has a small, known model set, so the flagship is prefilled (as of
    // December 2026) and the list endpoint is not relied on.
    format: "anthropic",
    baseURL: "https://api.z.ai/api/anthropic",
    host: "api.z.ai",
    // A Z.AI key is 32 hex characters, a dot, then 16 more.
    keyPlaceholder: "……………………………….………………",
    suggestedName: "Z.AI (GLM Coding Plan)",
    defaultModel: "glm-5.4",
  },
};

/**
 * The Coding Plan's OpenAI-compatible endpoint, shown as the alternative to the
 * preset above: the same key works there with the `openai` format.
 */
export const ZAI_OPENAI_BASE_URL = "https://api.z.ai/api/coding/paas/v4";

export function isVendorPreset(v: string): v is LLMVendorPreset {
  return Object.hasOwn(LLM_VENDOR_PRESETS, v);
}

/** isPresetDefaultModel reports whether a preset put this model into the form. */
export function isPresetDefaultModel(model: string): boolean {
  const m = model.trim();
  return Object.values(LLM_VENDOR_PRESETS).some((d) => d.defaultModel === m);
}

/** isPresetSuggestedName reports whether a preset auto-filled this profile name. */
export function isPresetSuggestedName(name: string): boolean {
  const n = name.trim();
  return Object.values(LLM_VENDOR_PRESETS).some((d) => d.suggestedName === n);
}

/** urlHost returns the lowercase hostname of raw, or "" when raw is empty or not a URL. */
export function urlHost(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (s === "") return "";
  try {
    return new URL(s).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * vendorPresetFor reports which vendor preset a format + base URL pair points
 * at, or "" for none. Only the host matters, so a profile saved with a pasted
 * full endpoint URL or a trailing slash still reopens as its vendor.
 */
export function vendorPresetFor(
  format: string | null | undefined,
  baseURL: string | null | undefined,
): LLMVendorPreset | "" {
  const host = urlHost(baseURL);
  if (host === "") return "";
  for (const id of Object.keys(LLM_VENDOR_PRESETS) as LLMVendorPreset[]) {
    if (LLM_VENDOR_PRESETS[id].format === format && LLM_VENDOR_PRESETS[id].host === host) return id;
  }
  return "";
}

/**
 * vendorPresetWhileEmpty reports the preset the operator picked in this session
 * for as long as the base URL is empty, and "" once any URL is set.
 *
 * Clearing the field must not silently turn the profile into a plain
 * OpenAI/Anthropic one, which would send the vendor key to that vendor's public
 * endpoint. Keeping the preset selected lets the form both show it and refuse
 * the save. Once any URL is typed, vendorPresetFor decides what is shown.
 */
export function vendorPresetWhileEmpty(
  chosen: LLMVendorPreset | "" | null | undefined,
  baseURL: string | null | undefined,
): LLMVendorPreset | "" {
  return chosen && (baseURL ?? "").trim() === "" ? chosen : "";
}

/** OpenRouter's public model catalog. Listing models needs no key. */
export const OPENROUTER_CATALOG_URL = "https://openrouter.ai/api/v1/models";

/** One entry of the picker list, normalised so an id-only list renders the same way. */
export interface CatalogEntry {
  id: string;
  /** Display name; equals id when the provider offers none. */
  name: string;
  /** Context window in K tokens; 0 = unknown. */
  contextK: number;
  /** Whether the model accepts tool calls, which every agent here relies on. */
  tools: boolean;
  /** USD per 1M tokens; 0 = free or unknown. */
  usdInPerM: number;
  usdOutPerM: number;
}

// Mirrors the form's cap on the context window (1M tokens).
const MAX_CONTEXT_K = 1000;

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** num parses a JSON number or a numeric string (OpenRouter quotes its prices); anything else is 0. */
function num(v: unknown): number {
  if (typeof v !== "number" && (typeof v !== "string" || v.trim() === "")) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function rec(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
}

function perMillion(v: unknown): number {
  const n = num(v);
  return n > 0 ? n * 1e6 : 0;
}

/**
 * parseOpenRouterCatalog normalises GET {OPENROUTER_CATALOG_URL}. Entries
 * without an id are dropped, and so are models that cannot answer in text
 * (image or audio output): they cannot drive an agent. Sorted by display name.
 */
export function parseOpenRouterCatalog(json: unknown): CatalogEntry[] {
  const items = rec(json).data;
  if (!Array.isArray(items)) return [];
  const out: CatalogEntry[] = [];
  for (const item of items) {
    const m = rec(item);
    const id = str(m.id);
    if (id === "") continue;
    const outputs = strList(rec(m.architecture).output_modalities);
    if (outputs.length > 0 && !outputs.includes("text")) continue;
    const context = num(m.context_length);
    const pricing = rec(m.pricing);
    out.push({
      id,
      name: str(m.name) || id,
      contextK: context > 0 ? Math.min(MAX_CONTEXT_K, Math.round(context / 1000)) : 0,
      tools: strList(m.supported_parameters).includes("tools"),
      usdInPerM: perMillion(pricing.prompt),
      usdOutPerM: perMillion(pricing.completion),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * catalogEntriesFromIds shapes the server-side list (ids only) for the picker.
 * Nothing is known about these models, so they all count as tool-calling: the
 * capability filter must not hide a model over missing information.
 */
export function catalogEntriesFromIds(ids: readonly string[]): CatalogEntry[] {
  return ids.map((id) => ({ id, name: id, contextK: 0, tools: true, usdInPerM: 0, usdOutPerM: 0 }));
}

/**
 * filterCatalog narrows the list by a case-insensitive substring of the id or
 * the display name, and can keep only tool-calling models. Sort order is kept.
 */
export function filterCatalog(entries: readonly CatalogEntry[], query: string, toolsOnly: boolean): CatalogEntry[] {
  const kept = toolsOnly ? entries.filter((e) => e.tools) : entries;
  const q = query.trim().toLowerCase();
  if (!q) return [...kept];
  return kept.filter((e) => e.id.toLowerCase().includes(q) || e.name.toLowerCase().includes(q));
}

/** catalogContextWindowK is the form's Context window (K) value for a picked model; "" = leave the field alone. */
export function catalogContextWindowK(entry: Pick<CatalogEntry, "contextK">): string {
  return entry.contextK > 0 ? String(entry.contextK) : "";
}

/** formatContextLength renders a K-token window compactly: 200K, 1M. Unknown (0) is "". */
export function formatContextLength(k: number): string {
  if (k <= 0) return "";
  if (k >= 1000) return `${Number((k / 1000).toFixed(1))}M`;
  return `${k}K`;
}

function usd(n: number): string {
  // Three decimals per million is the finest OpenRouter quotes ($0.001 per 1M).
  return String(Number(n.toFixed(3)));
}

/**
 * formatUsdPrice renders the input/output price per 1M tokens. `free` is the
 * translated word for a model that costs nothing on both sides.
 */
export function formatUsdPrice(entry: Pick<CatalogEntry, "usdInPerM" | "usdOutPerM">, free: string): string {
  if (entry.usdInPerM <= 0 && entry.usdOutPerM <= 0) return free;
  return `$${usd(entry.usdInPerM)} / $${usd(entry.usdOutPerM)} per 1M`;
}

/**
 * fetchOpenRouterCatalog reads the public catalog straight from the browser.
 * It sends no credentials, so nothing about this instance or its keys reaches
 * the vendor. The caller falls back to the server-side list when this fails:
 * a LAN or air-gapped console cannot reach the vendor from the browser.
 */
export async function fetchOpenRouterCatalog(fetchImpl: typeof fetch = fetch): Promise<CatalogEntry[]> {
  const res = await fetchImpl(OPENROUTER_CATALOG_URL, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseOpenRouterCatalog(await res.json());
}
