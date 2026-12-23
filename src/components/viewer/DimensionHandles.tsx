import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { useRef, useState } from "react";
import type { Parameter } from "@shared/types";
import {
  dimensionValueFromDrag,
  type DimensionHandle,
} from "@/lib/directManipulation";
import { formatParameterValue } from "@/lib/parameterPresentation";

/**
 * Experimental direct-manipulation handles, rendered inside the Canvas
 * at the model's bounding-box edges. Dragging a handle changes the
 * matching main-dimension parameter; the value is committed on release
 * (compiling on every pointer move would flood the worker), with a
 * live value bubble while dragging. Handles live outside the model
 * group so they never affect bounds, framing, or exports.
 */
export function DimensionHandles({
  handles,
  modelSize,
  onCommit,
  onDraggingChange,
}: {
  handles: DimensionHandle[];
  /** Model size in OpenSCAD mm [x, y, z]; the model is centred. */
  modelSize: readonly [number, number, number];
  onCommit: (parameter: Parameter, value: number) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const [drag, setDrag] = useState<{ axis: string; value: number } | null>(null);
  const dragState = useRef<{
    handle: DimensionHandle;
    startValue: number;
    plane: THREE.Plane;
    startPoint: THREE.Vector3;
    value: number;
  } | null>(null);

  const radius = Math.max(1.2, Math.max(...modelSize) * 0.035);
  const pad = radius * 1.6;
  // Viewer coordinates: OpenSCAD x → viewer x, z (height) → viewer y,
  // y (depth) → viewer -z, so the front depth edge sits at +z.
  const positionFor = (handle: DimensionHandle): [number, number, number] => {
    if (handle.axis === "x") return [modelSize[0] / 2 + pad, 0, 0];
    if (handle.axis === "z") return [0, modelSize[2] / 2 + pad, 0];
    return [0, 0, modelSize[1] / 2 + pad];
  };
  const axisVector = (handle: DimensionHandle) =>
    handle.axis === "x"
      ? new THREE.Vector3(1, 0, 0)
      : handle.axis === "z"
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(0, 0, 1);

  const intersect = (event: ThreeEvent<PointerEvent>, plane: THREE.Plane) => {
    const point = new THREE.Vector3();
    return event.ray.intersectPlane(plane, point) ? point : null;
  };

  return (
    <group>
      {handles.map((handle) => {
        const position = positionFor(handle);
        const isDragging = drag?.axis === handle.axis;
        const shownValue = isDragging ? drag.value : handle.value;
        return (
          <mesh
            key={handle.axis}
            position={position}
            renderOrder={10}
            onPointerDown={(event: ThreeEvent<PointerEvent>) => {
              event.stopPropagation();
              (event.target as Element).setPointerCapture?.(event.pointerId);
              const normal = new THREE.Vector3();
              event.camera.getWorldDirection(normal);
              const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
                normal,
                new THREE.Vector3(...position),
              );
              const startPoint = intersect(event, plane);
              if (!startPoint) return;
              dragState.current = {
                handle,
                startValue: handle.value,
                plane,
                startPoint,
                value: handle.value,
              };
              setDrag({ axis: handle.axis, value: handle.value });
              onDraggingChange(true);
            }}
            onPointerMove={(event: ThreeEvent<PointerEvent>) => {
              const state = dragState.current;
              if (!state || state.handle.axis !== handle.axis) return;
              event.stopPropagation();
              const point = intersect(event, state.plane);
              if (!point) return;
              const delta = point
                .clone()
                .sub(state.startPoint)
                .dot(axisVector(handle));
              const value = dimensionValueFromDrag(handle, state.startValue, delta);
              state.value = value;
              setDrag({ axis: handle.axis, value });
            }}
            onPointerUp={(event: ThreeEvent<PointerEvent>) => {
              const state = dragState.current;
              if (!state || state.handle.axis !== handle.axis) return;
              event.stopPropagation();
              dragState.current = null;
              setDrag(null);
              onDraggingChange(false);
              if (state.value !== state.startValue) {
                onCommit(handle.parameter, state.value);
              }
            }}
            onPointerCancel={() => {
              if (dragState.current?.handle.axis !== handle.axis) return;
              dragState.current = null;
              setDrag(null);
              onDraggingChange(false);
            }}
          >
            <sphereGeometry args={[radius, 24, 24]} />
            <meshBasicMaterial
              color={isDragging ? "#fbbf24" : "#38bdf8"}
              depthTest={false}
              transparent
              opacity={0.95}
            />
            {/* Labels offset inward from the bounding-box edge they sit
                on (width label ends at its handle, depth label above
                its handle) and below the viewer toolbar/dimension
                strip in z-order, so a projected label never covers
                the presets, tools, or strip on mobile. */}
            <Html center style={{ pointerEvents: "none" }} zIndexRange={[5, 0]}>
              <span
                data-testid={`dimension-handle-${handle.axis}`}
                style={{
                  transform:
                    handle.axis === "x"
                      ? isDragging
                        ? "translate(-100%, -2rem)"
                        : "translate(-100%, 0.75rem)"
                      : handle.axis === "y"
                        ? isDragging
                          ? "translate(-50%, -3.25rem)"
                          : "translate(-50%, -2.25rem)"
                        : isDragging
                          ? "translate(-50%, -2rem)"
                          : "translate(-50%, 1rem)",
                }}
                className={
                  "inline-block whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-semibold shadow-lg " +
                  (isDragging
                    ? "border-amber-300/60 bg-black/90 text-amber-200"
                    : "border-sky-300/40 bg-black/75 text-sky-100")
                }
              >
                {handle.parameter.displayName}:{" "}
                {formatParameterValue(handle.parameter, shownValue)}
              </span>
            </Html>
          </mesh>
        );
      })}
    </group>
  );
}
