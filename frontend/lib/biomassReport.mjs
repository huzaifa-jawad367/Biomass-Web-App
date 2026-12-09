function normalizeRange(range) {
  if (!Number.isFinite(range?.min) || !Number.isFinite(range?.max) || range.min > range.max) return null;
  return { min: range.min, max: range.max };
}

export function normalizeReportMetrics(metrics, range) {
  const bounds = normalizeRange(range);
  if (!metrics || !bounds) return null;
  const { imageryYear, medianDensity, validPixels, parcelPixels } = metrics;
  if (!Number.isInteger(imageryYear) || imageryYear < 2014 || imageryYear > new Date().getUTCFullYear() ||
      !Number.isFinite(medianDensity) || medianDensity < bounds.min || medianDensity > bounds.max ||
      !Number.isSafeInteger(validPixels) || !Number.isSafeInteger(parcelPixels) ||
      validPixels < 1 || validPixels > parcelPixels) return null;
  return { imageryYear, medianDensity, validPixels, parcelPixels };
}

export function normalizeReportFacts(input) {
  if (!Number.isFinite(input?.area) || input.area <= 0 || !Number.isFinite(input.meanDensity)) return null;
  const range = normalizeRange(input.range);
  const metrics = normalizeReportMetrics(input.metrics, range);
  if ((input.range != null && !range) || (input.metrics != null && !metrics)) return null;
  return { area: input.area, meanDensity: input.meanDensity, range, metrics };
}

function templateInterpretation({ range }) {
  if (!range) return "The mean summarizes the selected area. This saved result has no density range, so it cannot describe differences across the parcel.";
  if (range.min === range.max) return "The model returned the same density for every included pixel. The heatmap therefore shows a uniform estimate across the modeled area.";
  return "The model estimates different biomass densities across the selected area. Use the heatmap and its legend to compare modeled values. The mean summarizes the parcel and can hide variation within it.";
}

const instructions = [
  "Explain an aboveground biomass estimate for a reader unfamiliar with remote sensing.",
  "Write two or three short sentences of plain language in the interpretation field.",
  "Use only the supplied facts. The separate report already displays all numbers: do not repeat them or give new numbers.",
  "Describe modeled variation only when the range varies. You have no spatial information: do not name locations, directions, species, individual trees, or causes.",
  "Never imply field validation, measured biomass, carbon stocks, or change over time. No headings, markup, or lists.",
].join(" ");

const schema = {
  type: "object",
  properties: { interpretation: { type: "string" } },
  required: ["interpretation"],
  additionalProperties: false,
};

function configuration(env) {
  const provider = env.BIOMASS_REPORT_PROVIDER || (env.OPENAI_API_KEY ? "openai" : "template");
  if (provider === "local") {
    return {
      provider,
      model: env.BIOMASS_REPORT_MODEL || "qwen2.5:3b",
      url: (env.BIOMASS_REPORT_LOCAL_BASE_URL || "http://127.0.0.1:11434/v1").replace(/\/+$/, "") + "/chat/completions",
    };
  }
  if (provider === "openai") {
    return {
      provider,
      model: env.BIOMASS_REPORT_MODEL || "gpt-4.1-mini",
      key: env.OPENAI_API_KEY,
      url: "https://api.openai.com/v1/responses",
    };
  }
  return { provider: "template" };
}

async function generateInterpretation(config, facts, request) {
  if (config.provider === "openai" && !config.key) throw new Error("missing provider credentials");
  const input = JSON.stringify(facts);
  const body = config.provider === "openai"
    ? {
        model: config.model, instructions, input, store: false, max_output_tokens: 350,
        text: { format: { type: "json_schema", name: "biomass_report", schema, strict: true } },
      }
    : {
        model: config.model, max_tokens: 350, stream: false,
        messages: [{ role: "system", content: instructions }, { role: "user", content: input }],
        response_format: { type: "json_schema", json_schema: { name: "biomass_report", schema, strict: true } },
      };
  const response = await request(config.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(config.key ? { Authorization: "Bearer " + config.key } : {}),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(config.provider === "local" ? 30_000 : 15_000),
  });
  if (!response.ok) throw new Error("provider HTTP " + response.status);
  const data = await response.json();
  const content = config.provider === "openai"
    ? data.output?.filter(item => item.type === "message").flatMap(item => item.content)
        .find(item => item?.type === "output_text")?.text
    : data.choices?.[0]?.message?.content;
  const interpretation = JSON.parse(content).interpretation?.trim();
  if (typeof interpretation !== "string" || interpretation.length < 30 ||
      interpretation.length > 650 || /[\d<>\r\n]/.test(interpretation)) {
    throw new Error("invalid provider report");
  }
  return interpretation;
}

export async function createBiomassReport(facts, { env = process.env, request = fetch } = {}) {
  const config = configuration(env);
  const template = {
    facts,
    interpretation: templateInterpretation(facts),
    source: "template",
    fallback: false,
  };
  if (config.provider === "template") return template;

  try {
    const interpretation = await generateInterpretation(config, facts, request);
    return { ...template, interpretation, source: config.provider };
  } catch {
    return { ...template, fallback: true };
  }
}
