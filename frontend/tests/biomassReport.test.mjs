import assert from "node:assert/strict";
import test from "node:test";
import { createBiomassReport, normalizeReportFacts } from "../lib/biomassReport.mjs";

const facts = normalizeReportFacts({
  area: 0.0115,
  meanDensity: 75.38,
  range: { min: 9.28, max: 123.18 },
  metrics: { imageryYear: 2023, medianDensity: 70, validPixels: 90, parcelPixels: 100 },
  coordinates: [[1, 2]],
  imageUrl: "private image",
});
const interpretation = "The biomass raster shows modeled variation within the parcel. The mean describes the parcel as a whole.";

test("accepts old surveys while rejecting inconsistent pixel statistics", () => {
  assert.deepEqual(normalizeReportFacts({ area: 0.4, meanDensity: 18 }), {
    area: 0.4, meanDensity: 18, range: null, metrics: null,
  });
  assert.equal(normalizeReportFacts({
    ...facts, metrics: { ...facts.metrics, validPixels: 101 },
  }), null);
});

test("works without a key or provider request", async () => {
  const report = await createBiomassReport(facts, {
    env: {}, request: () => { throw new Error("unexpected request"); },
  });
  assert.equal(report.source, "template");
  assert.equal(report.fallback, false);
  assert.match(report.interpretation, /different biomass densities/);
});

test("OpenAI gets only summary facts and cannot overwrite numerical fields", async () => {
  let sentFacts;
  const report = await createBiomassReport(facts, {
    env: { BIOMASS_REPORT_PROVIDER: "openai", OPENAI_API_KEY: "placeholder" },
    request: async (url, options) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      const request = JSON.parse(options.body);
      assert.equal(request.store, false);
      assert.equal(request.text.format.type, "json_schema");
      sentFacts = JSON.parse(request.input);
      const text = JSON.stringify({ interpretation, meanDensity: 1000 });
      return Response.json({ output: [{ type: "message", content: [{ type: "output_text", text }] }] });
    },
  });
  assert.deepEqual(Object.keys(sentFacts), ["area", "meanDensity", "range", "metrics"]);
  assert.equal(report.source, "openai");
  assert.equal(report.interpretation, interpretation);
  assert.equal(report.facts.meanDensity, 75.38);
});

test("the local provider uses its own endpoint and rejects added numbers", async () => {
  const env = {
    BIOMASS_REPORT_PROVIDER: "local", BIOMASS_REPORT_LOCAL_BASE_URL: "http://localhost:11434/v1/",
    OPENAI_API_KEY: "must-not-be-sent-to-local",
  };
  let content = JSON.stringify({ interpretation });
  const request = async (url, options) => {
    assert.equal(url, "http://localhost:11434/v1/chat/completions");
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(JSON.parse(options.body).model, "qwen2.5:3b");
    return Response.json({ choices: [{ message: { content } }] });
  };
  assert.equal((await createBiomassReport(facts, { env, request })).source, "local");
  content = JSON.stringify({ interpretation: "This model identified 123 trees in the selected parcel." });
  const report = await createBiomassReport(facts, { env, request });
  assert.equal(report.source, "template");
  assert.equal(report.fallback, true);
});

test("a provider outage keeps the report available and identifies template use", async () => {
  const report = await createBiomassReport(facts, {
    env: { BIOMASS_REPORT_PROVIDER: "openai", OPENAI_API_KEY: "placeholder" },
    request: async () => new Response(null, { status: 503 }),
  });
  assert.equal(report.source, "template");
  assert.equal(report.fallback, true);
  assert.equal(report.facts, facts);
});

test("having an OpenAI key alone does not enable provider calls", async () => {
  let called = false;
  const report = await createBiomassReport(facts, {
    env: { OPENAI_API_KEY: "placeholder" },
    request: async () => { called = true; },
  });
  assert.equal(called, false);
  assert.equal(report.source, "template");
});

test("rejects fluent claims about unsupported species and field measurements", async () => {
  const content = JSON.stringify({ interpretation: "Field measurements confirmed the presence of spruce across the parcel." });
  const report = await createBiomassReport(facts, {
    env: { BIOMASS_REPORT_PROVIDER: "local" },
    request: async () => Response.json({ choices: [{ message: { content } }] }),
  });
  assert.equal(report.source, "template");
  assert.equal(report.fallback, true);
  assert.doesNotMatch(report.interpretation, /spruce|field measurements/);
});

test("uses the template without a provider call when the quota is unavailable", async () => {
  let called = false;
  const report = await createBiomassReport(facts, {
    env: { BIOMASS_REPORT_PROVIDER: "local" }, allowProvider: false,
    request: async () => { called = true; },
  });
  assert.equal(called, false);
  assert.equal(report.source, "template");
  assert.equal(report.fallback, true);
});
