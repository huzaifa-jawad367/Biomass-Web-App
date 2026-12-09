export const reportDescription = "Aboveground biomass estimated from Sentinel satellite imagery.";
export const estimateCaveat = "This is a model estimate and has not been independently validated against field measurements for this parcel. The BioMassters benchmark used Finnish forests. Accuracy may differ in other regions.";
export const fallbackNotice = "The template was used because model selection was unavailable.";
export const missingRaster = "Recalculate this result to generate a biomass raster.";
export const missingRange = "The density range was not stored with this result.";

export const density = (value) => value.toFixed(2);
export const count = new Intl.NumberFormat("en-US");

export const densityPalettes = {
  legacy: ["#000080", "#00e0ff", "#ffff00", "#800000"],
  viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
};

export function reportModelLabel(source) {
  if (source === "openai") return "OpenAI selected this interpretation";
  if (source === "local") return "Local model selected this interpretation";
  return "Template interpretation";
}
