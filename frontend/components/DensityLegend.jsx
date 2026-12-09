const lowDensityColor = "#000080";
const densityGradient = `linear-gradient(to right, ${lowDensityColor}, #00e0ff, #ffff00, #800000)`;

export default function DensityLegend({ range, barClassName, showLabels = false }) {
  const { min, max } = range;
  return (
    <>
      <div aria-hidden="true" className={barClassName}
        style={{ background: min === max ? lowDensityColor : densityGradient }} />
      <div className="flex justify-between tabular-nums">
        <span>{showLabels && "Min "}{min.toFixed(2)}</span>
        <span>{showLabels && "Max "}{max.toFixed(2)}</span>
      </div>
    </>
  );
}
