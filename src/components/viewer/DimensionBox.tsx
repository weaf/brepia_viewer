import { Html, Line } from "@react-three/drei";
import { useMemo } from "react";
import {
  dimensionBoxEdges,
  dimensionLabels,
  type ModelSizeMm,
} from "@/lib/dimensionBox";

/**
 * Wireframe bounding box around the model with a millimetre label on
 * one edge per axis, like the dimension box on Thingiverse. Rendered
 * outside Stage so it never contributes to model bounds or camera
 * fit, and raycast-free so it never intercepts model clicks.
 */
export function DimensionBox({
  sizeMm,
  colorMode,
}: {
  sizeMm: ModelSizeMm;
  colorMode: "dark" | "light";
}) {
  const points = useMemo(
    () => dimensionBoxEdges(sizeMm).flat(),
    [sizeMm],
  );
  const labels = useMemo(() => dimensionLabels(sizeMm), [sizeMm]);
  // Slate on the dark backdrop, warm stone on the light studio
  // backdrop; the label pills reuse the overlay tokens that already
  // follow the colour mode.
  const lineColor = colorMode === "light" ? "#8a7f6d" : "#9fb3c8";
  return (
    <group>
      <Line
        points={points}
        segments
        color={lineColor}
        lineWidth={1.5}
        transparent
        opacity={0.85}
        raycast={() => {}}
      />
      {labels.map((label) => (
        <Html
          key={label.axis}
          position={label.position}
          center
          zIndexRange={[5, 0]}
          style={{ pointerEvents: "none" }}
        >
          <span
            data-testid={`dimension-box-label-${label.axis}`}
            className="whitespace-nowrap rounded-md border border-brepia-overlay-border/25 bg-brepia-overlay/85 px-1.5 py-0.5 text-[11px] font-semibold text-brepia-overlay-text shadow-lg"
          >
            {label.text}
          </span>
        </Html>
      ))}
    </group>
  );
}
