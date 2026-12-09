const lowDensityColor = "#000080";
const densityGradient = `linear-gradient(to right, ${lowDensityColor}, #00e0ff, #ffff00, #800000)`;
const viridisLow = "#440154";
const viridisGradient = `linear-gradient(to right, ${viridisLow}, #3b528b, #21918c, #5ec962, #fde725)`;

export default function DensityLegend({ range, barClassName, showLabels = false, viridis = false }) {
  const { min, max } = range;
  const background = min === max
    ? (viridis ? viridisLow : lowDensityColor)
    : (viridis ? viridisGradient : densityGradient);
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
