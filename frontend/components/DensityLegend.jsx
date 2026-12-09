import { densityPalettes } from "../lib/biomassReportPresentation.mjs";

export default function DensityLegend({ range, barClassName, showLabels = false, viridis = false }) {
  const { min, max } = range;
  const palette = densityPalettes[viridis ? "viridis" : "legacy"];
  const background = min === max ? palette[0] : `linear-gradient(to right, ${palette.join(", ")})`;
  return (
    <>
      <div aria-hidden="true" className={barClassName}
        style={{ background }} />
      <div className="flex justify-between tabular-nums">
        <span>{showLabels && "Min "}{min.toFixed(2)}</span>
        <span>{showLabels && "Max "}{max.toFixed(2)}</span>
      </div>
    </>
  );
}
