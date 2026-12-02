import {
  catalogContextWindowK,
  catalogEntriesFromIds,
  fetchOpenRouterCatalog,
  filterCatalog,
  formatContextLength,
  formatUsdPrice,
  isPresetDefaultModel,
  isPresetSuggestedName,
  isVendorPreset,
  OPENROUTER_CATALOG_URL,
  OPENROUTER_PRESET,
  parseOpenRouterCatalog,
  urlHost,
  vendorPresetFor,
  vendorPresetWhileEmpty,
  ZAI_OPENAI_BASE_URL,
  ZAI_PRESET,
} from "./llm-presets.ts";
import assert from "node:assert/strict";
import test from "node:test";

// A trimmed copy of GET https://openrouter.ai/api/v1/models (December 2026).
const SAMPLE = {
  data: [
    {
      id: "z-ai/glm-5.4",
      name: "GLM 5.4",
      context_length: 204800,
      architecture: { modality: "text->text", input_modalities: ["text"], output_modalities: ["text"] },
      pricing: { prompt: "0.000001", completion: "0.000003", input_cache_read: "0.00000003" },
      supported_parameters: ["max_tokens", "reasoning", "temperature", "tool_choice", "tools"],
    },
    {
      id: "anthropic/claude-opus-4.8",
      name: "Anthropic: Claude Opus 4.8",
      context_length: 1048576,
      architecture: { modality: "text->text", input_modalities: ["text"], output_modalities: ["text"] },
      pricing: { prompt: "0.00000025", completion: "0.00000125" },
      supported_parameters: ["max_tokens", "tools", "tool_choice"],
    },
    {
      // Image output cannot drive an agent.
      id: "vendor/image-gen",
      name: "Image Gen",
      context_length: 8192,
      architecture: { modality: "text->image", input_modalities: ["text"], output_modalities: ["image"] },
      pricing: { prompt: "0", completion: "0" },
      supported_parameters: ["image"],
    },
    {
      // Text output, but no tool calling.
      id: "vendor/plain-chat",
      name: "Plain chat",
      context_length: 32768,
      architecture: { modality: "text->text", input_modalities: ["text"], output_modalities: ["text"] },
      pricing: { prompt: "0", completion: "0" },
      supported_parameters: ["max_tokens", "temperature"],
    },
    { name: "no id at all" },
    "not an object",
  ],
};

test("vendorPresetFor recognises the vendor endpoints by format and host", () => {
  assert.equal(vendorPresetFor("openai", "https://openrouter.ai/api/v1"), OPENROUTER_PRESET);
  assert.equal(vendorPresetFor("openai", "https://openrouter.ai/api/v1/"), OPENROUTER_PRESET);
  assert.equal(vendorPresetFor("openai", "https://OPENROUTER.ai/api/v1/chat/completions"), OPENROUTER_PRESET);
  assert.equal(vendorPresetFor("anthropic", "https://api.z.ai/api/anthropic"), ZAI_PRESET);
  // A pasted full endpoint still reopens as the vendor.
  assert.equal(vendorPresetFor("anthropic", "https://api.z.ai/api/anthropic/v1/messages"), ZAI_PRESET);
});

test("vendorPresetFor reports no preset for other formats, hosts, or empty values", () => {
  // The Coding Plan's OpenAI-compatible route is a plain openai profile, not the preset.
  assert.equal(vendorPresetFor("openai", ZAI_OPENAI_BASE_URL), "");
  assert.equal(vendorPresetFor("anthropic", "https://openrouter.ai/api/v1"), "");
  assert.equal(vendorPresetFor("openai", "https://api.openai.com/v1"), "");
  assert.equal(vendorPresetFor("openai", ""), "");
  assert.equal(vendorPresetFor("openai", "   "), "");
  assert.equal(vendorPresetFor("openai", null), "");
  assert.equal(vendorPresetFor("openai", "not a url"), "");
  assert.equal(vendorPresetFor(undefined, undefined), "");
});

test("urlHost is lowercase or empty", () => {
  assert.equal(urlHost("https://API.z.ai/api/anthropic"), "api.z.ai");
  assert.equal(urlHost(""), "");
  assert.equal(urlHost("gw.example/v1"), "");
});

test("isVendorPreset accepts only the defined presets", () => {
  assert.equal(isVendorPreset(OPENROUTER_PRESET), true);
  assert.equal(isVendorPreset(ZAI_PRESET), true);
  assert.equal(isVendorPreset("openai-compatible"), false);
  assert.equal(isVendorPreset("anthropic"), false);
});

test("isPresetDefaultModel matches a preset's prefilled model only", () => {
  assert.equal(isPresetDefaultModel("glm-5.4"), true);
  assert.equal(isPresetDefaultModel("  glm-5.4 "), true);
  assert.equal(isPresetDefaultModel("glm-4.6"), false);
  assert.equal(isPresetDefaultModel(""), false);
});

test("isPresetSuggestedName matches a preset's auto-filled name only", () => {
  assert.equal(isPresetSuggestedName("OpenRouter"), true);
  assert.equal(isPresetSuggestedName(" Z.AI (GLM Coding Plan) "), true);
  assert.equal(isPresetSuggestedName("OpenRouter production"), false);
  assert.equal(isPresetSuggestedName(""), false);
});

test("vendorPresetWhileEmpty keeps the chosen preset only while the base URL is empty", () => {
  assert.equal(vendorPresetWhileEmpty(OPENROUTER_PRESET, ""), OPENROUTER_PRESET);
  assert.equal(vendorPresetWhileEmpty(OPENROUTER_PRESET, "   "), OPENROUTER_PRESET);
  assert.equal(vendorPresetWhileEmpty(OPENROUTER_PRESET, null), OPENROUTER_PRESET);
  // Any URL typed: the real format + base URL decide what is shown.
  assert.equal(vendorPresetWhileEmpty(OPENROUTER_PRESET, "https://gw.example/v1"), "");
  assert.equal(vendorPresetWhileEmpty("", ""), "");
  assert.equal(vendorPresetWhileEmpty(undefined, ""), "");
});

test("parseOpenRouterCatalog normalises entries and drops unusable models", () => {
  const out = parseOpenRouterCatalog(SAMPLE);
  assert.deepEqual(
    out.map((e) => e.id),
    // Sorted by display name (Anthropic…, GLM…, Plain…); the image model, the
    // id-less entry, and the string are gone.
    ["anthropic/claude-opus-4.8", "z-ai/glm-5.4", "vendor/plain-chat"],
  );
  const glm = out.find((e) => e.id === "z-ai/glm-5.4");
  assert.deepEqual(glm, {
    id: "z-ai/glm-5.4",
    name: "GLM 5.4",
    contextK: 205,
    tools: true,
    usdInPerM: 1,
    usdOutPerM: 3,
  });
  const opus = out.find((e) => e.id === "anthropic/claude-opus-4.8");
  assert.equal(opus.contextK, 1000, "the context window is capped at the form's 1M limit");
  assert.equal(opus.usdInPerM, 0.25);
  assert.equal(opus.usdOutPerM, 1.25);
  assert.equal(out.find((e) => e.id === "vendor/plain-chat").tools, false);
});

test("parseOpenRouterCatalog falls back to the id and tolerates odd input", () => {
  const [anon] = parseOpenRouterCatalog({ data: [{ id: "x/y", context_length: "64000" }] });
  assert.equal(anon.name, "x/y", "a model without a display name shows its id");
  assert.equal(anon.contextK, 64, "a quoted context length is accepted");
  assert.equal(anon.tools, false);
  assert.deepEqual(parseOpenRouterCatalog({ data: [] }), []);
  assert.deepEqual(parseOpenRouterCatalog({}), []);
  assert.deepEqual(parseOpenRouterCatalog(null), []);
  assert.deepEqual(parseOpenRouterCatalog("nope"), []);
  // Absent output modalities (older catalogs) must not drop a model.
  assert.equal(parseOpenRouterCatalog({ data: [{ id: "a/b" }] }).length, 1);
});

test("catalogEntriesFromIds marks unknown models as tool-calling so the filter never hides them", () => {
  assert.deepEqual(catalogEntriesFromIds(["a/b", "c/d"]), [
    { id: "a/b", name: "a/b", contextK: 0, tools: true, usdInPerM: 0, usdOutPerM: 0 },
    { id: "c/d", name: "c/d", contextK: 0, tools: true, usdInPerM: 0, usdOutPerM: 0 },
  ]);
});

test("filterCatalog matches the id or the display name, case-insensitively", () => {
  const all = parseOpenRouterCatalog(SAMPLE);
  assert.deepEqual(filterCatalog(all, "", false), all);
  assert.deepEqual(
    filterCatalog(all, "CLAUDE", false).map((e) => e.id),
    ["anthropic/claude-opus-4.8"],
  );
  assert.deepEqual(
    filterCatalog(all, "z-ai/", false).map((e) => e.id),
    ["z-ai/glm-5.4"],
  );
  assert.deepEqual(filterCatalog(all, "nothing matches", false), []);
});

test("filterCatalog can keep only tool-calling models", () => {
  const all = parseOpenRouterCatalog(SAMPLE);
  const ids = filterCatalog(all, "", true).map((e) => e.id);
  assert.deepEqual(ids, ["anthropic/claude-opus-4.8", "z-ai/glm-5.4"]);
  // The original array is never mutated.
  assert.equal(all.length, 3);
});

test("catalogContextWindowK fills the form only when the window is known", () => {
  assert.equal(catalogContextWindowK({ contextK: 205 }), "205");
  assert.equal(catalogContextWindowK({ contextK: 0 }), "");
});

test("formatContextLength is compact", () => {
  assert.equal(formatContextLength(0), "");
  assert.equal(formatContextLength(32), "32K");
  assert.equal(formatContextLength(200), "200K");
  assert.equal(formatContextLength(1000), "1M");
  assert.equal(formatContextLength(1049), "1M");
  assert.equal(formatContextLength(2000), "2M");
});

test("formatUsdPrice quotes per 1M tokens, or the translated word for a free model", () => {
  assert.equal(formatUsdPrice({ usdInPerM: 1, usdOutPerM: 3 }, "Free"), "$1 / $3 per 1M");
  assert.equal(formatUsdPrice({ usdInPerM: 0.25, usdOutPerM: 1.25 }, "Free"), "$0.25 / $1.25 per 1M");
  assert.equal(formatUsdPrice({ usdInPerM: 0.03, usdOutPerM: 0 }, "Free"), "$0.03 / $0 per 1M");
  assert.equal(formatUsdPrice({ usdInPerM: 0, usdOutPerM: 0 }, "Ücretsiz"), "Ücretsiz");
});

test("fetchOpenRouterCatalog reads the public catalog without credentials", async () => {
  const calls = [];
  const entries = await fetchOpenRouterCatalog(async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(SAMPLE), { status: 200 });
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, OPENROUTER_CATALOG_URL);
  assert.equal(calls[0].url, "https://openrouter.ai/api/v1/models");
  // No key, no auth header of any kind: the catalog is public.
  assert.equal(Object.keys(calls[0].init.headers ?? {}).length, 0);
  assert.equal(entries.length, 3);
});

test("fetchOpenRouterCatalog fails on a non-OK response so the caller can fall back", async () => {
  await assert.rejects(
    fetchOpenRouterCatalog(async () => new Response("nope", { status: 503 })),
    /HTTP 503/,
  );
});
