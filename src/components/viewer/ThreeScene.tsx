import { Canvas, type ThreeEvent } from "@react-three/fiber";
import {
  Stage,
  Environment,
  OrthographicCamera,
  PerspectiveCamera,
  Line,
  Html,
} from "@react-three/drei";
import * as THREE from "three";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, BoxSelect, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Lock, Moon, Move3D, Ruler, Scan, Sun, Undo2, Unlock, X } from "lucide-react";
import { ViewGizmo } from "@/components/viewer/ViewGizmo";
import OrthographicCube from "@/components/viewer/OrthographicCube";
import PerspectiveCube from "@/components/viewer/PerspectiveCube";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { distanceBetweenModelPoints, type ModelPoint } from "@/lib/measureDistance";
import { inclinationFromHorizontal, inclinationGuides, formatDistanceFromModelUnits, type DistanceUnit } from "@/lib/measurementGeometry";
import { pickFeatureSnap } from "@/lib/featureSnap";
import type { FeatureEdge } from "@/lib/featureEdgeTopology";
import {
  resolveViewerBackgroundLightness,
  themedViewerBackgroundColor,
  VIEWER_BACKGROUND_LIGHTNESS_EVENT,
  VIEWER_BACKGROUND_STORAGE_KEY,
} from "@/lib/viewerBackground";
import { useAppearance } from "@/contexts/AppearanceContext";
import { colorModeOption } from "@/lib/colorMode";
import { scadToViewerOffset, type VisualMoveOffset } from "@/lib/visualMoveAxes";
import { sourceGroupBounds } from "@/lib/gradient/sourceGroupBounds";
import { VIEWER_FIT_PADDING, doubleClickResetsView, modelRadius } from "@/lib/cameraFraming";
import { snapNoticeLabel } from "@/lib/snapNotice";
import { DimensionBox } from "@/components/viewer/DimensionBox";
import {
  DIMENSION_BOX_STORAGE_KEY,
  readDimensionBoxPreference,
  type ModelSizeMm,
} from "@/lib/dimensionBox";

const DEFAULT_VIEWER_BACKGROUND_COLOR = "#3B3B3B";
const VIEWER_GESTURE_HINT_KEY = "brepia.viewer.gestureHintDismissed";
interface ThreeSceneProps {
  geometry: THREE.BufferGeometry | null;
  color: string;
  isMobile?: boolean;
  backgroundColor?: string;
  coloredGroup?: THREE.Group | null;
  partGroup?: THREE.Group | null;
  partStatus?: 'available' | 'single-component' | 'too-complex' | 'too-many-parts' | null;
  featureEdges?: readonly FeatureEdge[];
  /** Preview-only transform until a separately verified code change is applied. */
  visualEditAllowed?: boolean;
  onGradientPick?: (point: ModelPoint) => void;
  gradientPickPoints?: ModelPoint[] | null;
  onGradientCancel?: () => void;
  onPartMoveChange?: (value: { partIndex: number; offset: VisualMoveOffset } | null) => void;
  /** Identity of the opened model; changing it starts a fresh camera session. */
  modelKey?: string;
  /**
   * Identity of what is being framed within the model; changing it
   * reframes (default direction, fitted) even under a manual camera.
   * Pass e.g. the previewed history version's id while previewing and
   * a stable value otherwise, so a larger previewed version is never
   * left clipped by the current version's framing.
   */
  fitKey?: string;
}

// Outside Stage: feedback must never contribute to model bounds or camera fit.
import {
  CameraFramingController,
  GradientPickOverlay,
  MobileMeasurementHandles,
  ViewerControls,
  VisualMoveManipulator,
  VisualPartPointerPicker,
  type ModelSurfacePointer,
} from "@/components/viewer/ThreeSceneParts";

export function ThreeScene({
  geometry,
  color,
  isMobile = false,
  backgroundColor = DEFAULT_VIEWER_BACKGROUND_COLOR,
  coloredGroup,
  partGroup = null,
  partStatus = null,
  featureEdges = [],
  visualEditAllowed = false,
  onPartMoveChange,
  onGradientPick,
  gradientPickPoints = null,
  onGradientCancel,
  modelKey,
  fitKey,
}: ThreeSceneProps) {
  const { colorMode } = useAppearance();
  const [isOrthographic, setIsOrthographic] = useState(true);
  const [uprightLocked, setUprightLocked] = useState(true);
  const [measuring, setMeasuring] = useState(false);
  const [visualMoving, setVisualMoving] = useState(false);
  const [visualMoveMode, setVisualMoveMode] = useState<'whole' | 'part'>('whole');
  const [selectedPart, setSelectedPart] = useState<number | null>(null);
  const [partOffsets, setPartOffsets] = useState<Record<number, VisualMoveOffset>>({});
  // Camera framing is owned by CameraFramingController. A newly opened
  // model is fitted; once the user frames manually, parameter renders
  // and mode toggles (measure/move/expanded) never override that
  // framing. The Fit/Reset button (or double-click) re-arms auto-fit.
  const [cameraManuallyAdjusted, setCameraManuallyAdjusted] = useState(false);
  const preserveCamera = useCallback(() => setCameraManuallyAdjusted(true), []);
  const [fitRequest, setFitRequest] = useState(0);
  const resetView = useCallback(() => {
    setCameraManuallyAdjusted(false);
    setFitRequest((request) => request + 1);
  }, []);
  const [gestureHintDismissed, setGestureHintDismissed] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(VIEWER_GESTURE_HINT_KEY) === "1";
  });
  const dismissGestureHint = useCallback(() => {
    setGestureHintDismissed(true);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(VIEWER_GESTURE_HINT_KEY, "1");
    }
  }, []);
  useEffect(() => {
    if (gestureHintDismissed) return;
    const timer = window.setTimeout(dismissGestureHint, 8000);
    return () => window.clearTimeout(timer);
  }, [gestureHintDismissed, dismissGestureHint]);
  const previousModelKey = useRef(modelKey);
  useEffect(() => {
    if (previousModelKey.current === modelKey) return;
    previousModelKey.current = modelKey;
    resetView();
  }, [modelKey, resetView]);
  const previousFitKey = useRef(fitKey);
  useEffect(() => {
    if (previousFitKey.current === fitKey) return;
    previousFitKey.current = fitKey;
    resetView();
  }, [fitKey, resetView]);
  const [visualMoveAxis, setVisualMoveAxis] = useState<0 | 1 | 2>(0);
  // UI and saved preview delta use OpenSCAD XYZ (Z-up), not Three.js XYZ (Y-up).
  const [visualMoveDelta, setVisualMoveDelta] = useState<VisualMoveOffset>([0, 0, 0]);
  const [draggingVisualMove, setDraggingVisualMove] = useState(false);
  const [pinchingVisualMove, setPinchingVisualMove] = useState(false);
  const [mobilePrecisionExpanded, setMobilePrecisionExpanded] = useState(false);
  const [measurementMode, setMeasurementMode] = useState<"distance" | "angle">("distance");
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("mm");
  const [snapping, setSnapping] = useState(true);
  const [snapNotice, setSnapNotice] = useState<string | null>(null);
  const [autoPlaceMobileLine, setAutoPlaceMobileLine] = useState(false);
  const [draggingMeasurement, setDraggingMeasurement] = useState(false);
  const [mobileMeasurePanelExpanded, setMobileMeasurePanelExpanded] = useState(true);
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const renderedModelRef = useRef<THREE.Group>(null);
  const [measurementPoints, setMeasurementPoints] = useState<ModelPoint[]>([]);
  // Keep the initial layout stable across responsive resizes. The
  // orientation cube is visible by default on mobile and desktop
  // alike (Tony asked for it back); the cube button in the toolbar
  // toggles it off/on for the session.
  const [initialIsMobile] = useState(isMobile);
  const [showViewGizmo, setShowViewGizmo] = useState(true);
  // Dimension box (wireframe + mm labels) around the model, visible
  // by default at Tony's request; the toolbar button toggles it and
  // the choice persists per device.
  const [showDimensionBox, setShowDimensionBox] = useState(() => {
    if (typeof window === "undefined") return true;
    return readDimensionBoxPreference(
      window.localStorage.getItem(DIMENSION_BOX_STORAGE_KEY),
    );
  });
  const toggleDimensionBox = useCallback(() => {
    setShowDimensionBox((visible) => {
      const next = !visible;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(DIMENSION_BOX_STORAGE_KEY, String(next));
      }
      return next;
    });
  }, []);
  const defaultBackgroundLightness = useMemo(
    () => hexColorToLightness(backgroundColor),
    [backgroundColor],
  );
  const [backgroundLightness, setBackgroundLightness] = useState(() => {
    if (typeof window === "undefined") return defaultBackgroundLightness;
    return resolveViewerBackgroundLightness(
      window.localStorage.getItem(VIEWER_BACKGROUND_STORAGE_KEY),
      defaultBackgroundLightness,
    );
  });
  useEffect(() => {
    if (!visualEditAllowed) {
      setVisualMoving(false);
      setVisualMoveDelta([0, 0, 0]);
      setDraggingVisualMove(false);
    }
  }, [visualEditAllowed]);

  useEffect(() => {
    // A new render invalidates any preview-only transform.
    setVisualMoving(false);
    setVisualMoveDelta([0, 0, 0]);
    setVisualMoveMode('whole');
    setSelectedPart(null);
    setPartOffsets({});
  }, [geometry, coloredGroup, partGroup]);

  // Light mode tints the backdrop warm; the brightness slider below
  // keeps owning lightness. Dark has no tint, so its backdrop is the
  // same neutral gray as before.
  const viewerBackgroundColor = useMemo(
    () =>
      themedViewerBackgroundColor(
        backgroundLightness,
        colorModeOption(colorMode).viewerTint,
      ),
    [backgroundLightness, colorMode],
  );

  // Toggling light/dark suggests a matching backdrop brightness; move
  // the slider there once. Adjusting the slider afterwards wins and
  // persists until the next toggle.
  useEffect(() => {
    const onThemeLightness = (event: Event) => {
      const lightness = (event as CustomEvent<number>).detail;
      if (Number.isFinite(lightness)) {
        setBackgroundLightness(Math.min(100, Math.max(0, lightness)));
      }
    };
    window.addEventListener(VIEWER_BACKGROUND_LIGHTNESS_EVENT, onThemeLightness);
    return () =>
      window.removeEventListener(
        VIEWER_BACKGROUND_LIGHTNESS_EVENT,
        onThemeLightness,
      );
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      VIEWER_BACKGROUND_STORAGE_KEY,
      String(backgroundLightness),
    );
  }, [backgroundLightness]);

  // The colored group's meshes sit at their raw OpenSCAD coordinates.
  // Offset so the combined bounds are centered at origin, mirroring the
  // STL path's geom.center() behavior. Camera controls can then use the scene
  // origin as a stable visual pivot regardless of the model's authored datum.
  const groupCenterOffset = useMemo(() => {
    if (!coloredGroup) return null;
    const box = sourceGroupBounds(coloredGroup);
    if (box.isEmpty()) return new THREE.Vector3();
    return box.getCenter(new THREE.Vector3()).negate();
  }, [coloredGroup]);

  // This overlay never changes source code or the STL/OFF output buffers.
  useEffect(() => {
    setMeasurementPoints([]);
    setSnapNotice(null);
  }, [geometry, coloredGroup]);

  const visualMoveHandleLength = useMemo(() => {
    const box = coloredGroup
      ? sourceGroupBounds(coloredGroup)
      : geometry ? new THREE.Box3().setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute) : null;
    return box && !box.isEmpty() ? Math.max(2, box.getSize(new THREE.Vector3()).length() * 0.4) : 5;
  }, [geometry, coloredGroup]);

  const geometryCenterOffset = useMemo(() => {
    if (!geometry) return null;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box || box.isEmpty()) return new THREE.Vector3();
    return box.getCenter(new THREE.Vector3()).negate();
  }, [geometry]);


  // Bounding-sphere radius of the model itself (never overlays or move
  // handles), used for deterministic camera framing. The model is
  // rendered centered on the origin, so no center is needed.
  const framingRadius = useMemo(() => {
    // Fit against the largest current representation of the model.
    // The colored group, the STL geometry, and the part group are
    // refreshed at different points during a render; trusting only
    // one could frame against stale bounds and clip the model that
    // is actually on screen (e.g. after a parameter jump or a
    // history preview). The radius is the bounding-sphere radius
    // (half the box diagonal), so the fit contains the whole model
    // however it is rotated.
    const boxes = [
      coloredGroup ? sourceGroupBounds(coloredGroup) : null,
      partGroup ? sourceGroupBounds(partGroup) : null,
      geometry
        ? new THREE.Box3().setFromBufferAttribute(
            geometry.getAttribute("position") as THREE.BufferAttribute,
          )
        : null,
    ];
    let radius: number | null = null;
    for (const box of boxes) {
      if (!box || box.isEmpty()) continue;
      const size = box.getSize(new THREE.Vector3());
      const candidate = modelRadius({ x: size.x, y: size.y, z: size.z });
      radius = radius === null ? candidate : Math.max(radius, candidate);
    }
    return radius;
  }, [geometry, coloredGroup, partGroup]);
  // The model's own dimensions in OpenSCAD axes, from the geometry
  // actually on screen (so parameter changes and history preview
  // update the box with the model). Same bounds the info tab /
  // Print check reports; no printer-fit judgement.
  const modelSizeMm = useMemo<ModelSizeMm | null>(() => {
    const box = coloredGroup
      ? sourceGroupBounds(coloredGroup)
      : geometry
        ? new THREE.Box3().setFromBufferAttribute(
            geometry.getAttribute("position") as THREE.BufferAttribute,
          )
        : null;
    if (!box || box.isEmpty()) return null;
    const size = box.getSize(new THREE.Vector3());
    if (!(size.x > 0 && size.y > 0 && size.z > 0)) return null;
    return [size.x, size.y, size.z];
  }, [geometry, coloredGroup]);
  const defaultCameraDirection = useMemo<readonly [number, number, number]>(
    () => (initialIsMobile ? [-100, 150, 100] : [-100, 100, 100]),
    [initialIsMobile],
  );

  const resolveMeasurementPoint = useCallback(
    (event: ModelSurfacePointer) => {
      let point: ModelPoint = [event.point.x,event.point.y,event.point.z];
      let snapKind: string | null = null;
      if (snapping && featureEdges.length) {
        const target=renderedModelRef.current;
        const bounds=sceneHostRef.current?.getBoundingClientRect();
        const modelCenter=coloredGroup ? groupCenterOffset : geometryCenterOffset;
        if (target && bounds && modelCenter) {
          target.updateWorldMatrix(true,false);
          // Stage and nested model groups can move or resize the scene.
          // Project candidates through the live world matrix, never through
          // an assumed X rotation or a hardcoded preview scale.
          const toWorld=(raw: ModelPoint): ModelPoint => {
            const local=new THREE.Vector3(raw[0],raw[1],raw[2]).add(modelCenter);
            target.localToWorld(local);
            return [local.x,local.y,local.z];
          };
          const worldFeatureEdges=featureEdges.map((edge) => ({
            ...edge,start:toWorld(edge.start),end:toWorld(edge.end),
          }));
          const modelSize = new THREE.Box3()
            .setFromObject(target)
            .getSize(new THREE.Vector3()).length() || 1;
          const isVisible=(candidate: THREE.Vector3) => {
            const camera=event.camera;
            // A camera ray can graze a triangulated corner and miss a front
            // face exactly on its boundary. Compare against the actual surface
            // hit as an additional occlusion gate, including ortho cameras.
            const viewDirection=new THREE.Vector3();
            camera.getWorldDirection(viewDirection);
            const surfaceDepth=event.point.clone().sub(camera.position).dot(viewDirection);
            const candidateDepth=candidate.clone().sub(camera.position).dot(viewDirection);
            if (candidateDepth > surfaceDepth + Math.max(0.1,modelSize*0.08)) {
              return false;
            }
            if (candidate.distanceTo(event.point) > Math.max(0.15,modelSize*0.16)) {
              return false;
            }
            const isPerspective=camera instanceof THREE.PerspectiveCamera;
            const direction=new THREE.Vector3();
            const origin=new THREE.Vector3();
            if (isPerspective) {
              origin.copy(camera.position);
              direction.copy(candidate).sub(origin);
            } else {
              camera.getWorldDirection(direction);
              origin.copy(candidate).addScaledVector(direction,-2000);
              direction.copy(candidate).sub(origin);
            }
            const distance=direction.length();
            const first=new THREE.Raycaster(
              origin,direction.normalize(),0,distance+0.1,
            ).intersectObject(target,true)[0];
            return !first || first.distance >= distance - 0.1;
          };
          const selected=pickFeatureSnap({
            edges:worldFeatureEdges,
            pointerNdc:event.pointer,
            camera:event.camera,
            ray:event.ray,
            viewport:{width:bounds.width,height:bounds.height},
            maxPixels:isMobile ? 24 : 16,
            isVisible,
          });
          if (selected) {
            point=selected.point;
            snapKind=snapNoticeLabel(selected.kind, selected.shellIndex);
          }
        }
      }
      return { point, snapKind };
    },
    [snapping, featureEdges, coloredGroup, groupCenterOffset, geometryCenterOffset, isMobile],
  );

  useEffect(() => {
    if (!onGradientPick) return;
    setVisualMoving(false);
    setMeasuring(false);
    setDraggingVisualMove(false);
    setDraggingMeasurement(false);
    setVisualMoveDelta([0,0,0]);
  }, [onGradientPick]);

  const chooseMeasurementPoint = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      if (onGradientPick) {
        if (event.delta > 4 || !coloredGroup || !groupCenterOffset || !renderedModelRef.current) return;
        event.stopPropagation();
        const target=renderedModelRef.current;
        target.updateWorldMatrix(true,false);
        const raw=target.worldToLocal(event.point.clone()).sub(groupCenterOffset);
        onGradientPick(raw.toArray() as ModelPoint);
        return;
      }
      if (!measuring || event.delta > 4 || draggingMeasurement) return;
      event.stopPropagation();
      const { point, snapKind } = resolveMeasurementPoint(event);
      setSnapNotice(snapKind);
      setMeasurementPoints((previous) =>
        previous.length >= 2
          ? [point]
          : [...previous, point],
      );
    },
    [measuring, resolveMeasurementPoint, draggingMeasurement, onGradientPick, coloredGroup, groupCenterOffset],
  );

  const dragMeasurementEndpoint = useCallback(
    (index: number, sample: ModelSurfacePointer) => {
      const { point, snapKind } = resolveMeasurementPoint(sample);
      setMeasurementPoints((previous) =>
        previous.length === 2
          ? previous.map((old, i) => i === index ? point : old)
          : previous,
      );
      setSnapNotice(snapKind);
    },
    [resolveMeasurementPoint],
  );

  const measuredDistance =
    measurementMode === "distance" && measurementPoints.length === 2
      ? distanceBetweenModelPoints(measurementPoints[0], measurementPoints[1])
      : null;
  const measuredAngle =
    measurementMode === "angle" && measurementPoints.length === 2
      ? inclinationFromHorizontal(measurementPoints[0], measurementPoints[1])
      : null;
  const angleGuides = useMemo(
    () => measurementMode === "angle" && measurementPoints.length === 2
      ? inclinationGuides(measurementPoints[0], measurementPoints[1])
      : null,
    [measurementMode, measurementPoints],
  );
  const distanceLabel =
    measuredDistance === null
      ? null
      : formatDistanceFromModelUnits(measuredDistance, distanceUnit);
  const angleLabel =
    measuredAngle === null ? null : measuredAngle.toFixed(1) + "°";





  // Controls wrap the displayed mesh only in the explicit preview mode.
  // The OpenSCAD source and the export buffers remain untouched.
  const modelElement = useMemo(() => coloredGroup && groupCenterOffset ? (
    <group ref={renderedModelRef} rotation={[-Math.PI / 2, 0, 0]} onClick={chooseMeasurementPoint}>
      <primitive object={coloredGroup} position={groupCenterOffset.toArray()} />
    </group>
  ) : geometry && geometryCenterOffset ? (
    <group ref={renderedModelRef} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh geometry={geometry} position={geometryCenterOffset.toArray()} onClick={chooseMeasurementPoint}>
        <meshStandardMaterial color={color} metalness={0.6} roughness={0.3} envMapIntensity={0.3} />
      </mesh>
    </group>
  ) : null, [coloredGroup, groupCenterOffset, geometry, geometryCenterOffset, color, chooseMeasurementPoint]);

  const partObjects = useMemo(() => (partGroup?.userData.parts ?? []) as THREE.Group[], [partGroup]);
  // Highlight only the selected preview component; no source or export mutation.
  useEffect(() => {
    partObjects.forEach((part, index) => part.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        if (!(material instanceof THREE.MeshStandardMaterial)) return;
        material.emissive.setHex(index === selectedPart && visualMoveMode === 'part' ? 0x0066ff : 0x000000);
        material.emissiveIntensity = index === selectedPart && visualMoveMode === 'part' ? 0.55 : 0;
      });
    }));
  }, [partObjects, selectedPart, visualMoveMode]);

  // A Three.Object3D is reparented when mounted as a primitive. Freeze its
  // component references separately from the mutable Group.children array.
  const availablePartCount = partObjects.length;
  const selectedPartOffset = selectedPart === null ? [0,0,0] as VisualMoveOffset
    : (partOffsets[selectedPart] ?? [0,0,0] as VisualMoveOffset);
  // Stable during a drag: otherwise VisualMoveManipulator cleans up its
  // native pointer listeners whenever parent state changes.
  const setSelectedPartOffset = useCallback((offset: VisualMoveOffset) => {
    if (selectedPart === null) return;
    setPartOffsets(current => ({ ...current, [selectedPart]: offset }));
  }, [selectedPart]);
  const cycleSelectedPart = (step: -1 | 1) => {
    if (availablePartCount < 2) return;
    setDraggingVisualMove(false);
    setSelectedPart(previous => previous === null
      ? (step === 1 ? 0 : availablePartCount - 1)
      : (previous + step + availablePartCount) % availablePartCount);
  };
  const resetSelectedPart = () => {
    if (selectedPart === null) return;
    setPartOffsets(current => ({ ...current, [selectedPart]: [0,0,0] }));
  };
  const [sourceMoveX, sourceMoveY, sourceMoveZ] = selectedPartOffset;
  useEffect(() => {
    onPartMoveChange?.(visualEditAllowed && visualMoving && visualMoveMode === 'part' && selectedPart !== null
      ? {partIndex:selectedPart,offset:[sourceMoveX,sourceMoveY,sourceMoveZ]}
      : null);
  }, [onPartMoveChange, visualEditAllowed, visualMoving, visualMoveMode, selectedPart,
      sourceMoveX,sourceMoveY,sourceMoveZ]);
  // Both meshes and offsets are temporary. Never write to the source or exports.
  const partModelElement = partGroup && groupCenterOffset && availablePartCount > 1 ? (
    <group ref={renderedModelRef}>
      {partObjects.map((part, index) => {
        const offset = partOffsets[index] ?? [0,0,0] as VisualMoveOffset;
        const center = part.userData.center as [number, number, number];
        const worldCenter = scadToViewerOffset([
          center[0] + groupCenterOffset.x,
          center[1] + groupCenterOffset.y,
          center[2] + groupCenterOffset.z,
        ]);
        // Centre the selected gizmo on the component, not the entire model.
        // The extra inverse translation leaves the source-space mesh untouched.
        const partVisual = (
          <group rotation={[-Math.PI / 2, 0, 0]}>
            <primitive object={part} position={groupCenterOffset.toArray()}
              // Select on pointer-down, not only click. The selected gizmo
              // captures pointer-up during drag; click is not guaranteed to
              // arrive after a touch or a previous part movement.
              onPointerDown={(event: ThreeEvent<PointerEvent>) => {
                if (selectedPart !== index) {
                  event.stopPropagation();
                  setSelectedPart(index);
                }
              }}
              onClick={(event: ThreeEvent<MouseEvent>) => {
                if (event.delta > 4) return;
                event.stopPropagation();
                setSelectedPart(index);
              }}
            />
          </group>
        );
        return index === selectedPart ? (
          <VisualMoveManipulator key={index} axis={visualMoveAxis} offset={selectedPartOffset}
            basePosition={worldCenter} isMobile={isMobile} mobileTouchGain={0.75}
            handleLength={Math.max(2, visualMoveHandleLength * 0.35)}
            onAxisChange={setVisualMoveAxis} onOffsetChange={setSelectedPartOffset}
            onDraggingChange={setDraggingVisualMove} onPinchingChange={setPinchingVisualMove}
            onUserCameraMove={preserveCamera}>
            <group position={worldCenter.map(value => -value) as [number,number,number]}>
              {partVisual}
            </group>
          </VisualMoveManipulator>
        ) : (
          <group key={index} position={scadToViewerOffset(offset)}>
            {partVisual}
          </group>
        );
      })}
    </group>
  ) : null;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      <div
        ref={sceneHostRef}
        className="relative min-h-0 flex-1"
        data-camera-auto-fit={!cameraManuallyAdjusted ? "true" : "false"}
        onWheelCapture={preserveCamera}
        onDoubleClickCapture={(event) => {
          // Capture phase, before the canvas/controls see the event:
          // OrbitControls/ArcballControls attach their own pointer
          // handlers to the canvas and must not swallow the reset.
          // Works while measuring too, as the Fit button promises.
          const interactiveTarget = Boolean(
            (event.target as HTMLElement).closest(
              "button, select, input, a, [role='switch'], [role='slider']",
            ),
          );
          if (
            doubleClickResetsView({
              gradientPicking: Boolean(onGradientPick),
              visualMoving,
              interactiveTarget,
            })
          ) {
            resetView();
          }
        }}
      >
      {gradientPickPoints!==null&&<div role="status" aria-live="polite" data-testid="gradient-model-pick-status" className="pointer-events-none absolute left-3 top-16 z-30 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-md border border-adam-blue/50 bg-adam-neutral-900/95 px-3 py-2 text-xs text-adam-text-primary">
        <span>{gradientPickPoints.length===2 ? 'Direction selected · 2/2' : `Pick direction · ${gradientPickPoints.length}/2 · ${gradientPickPoints.length ? 'Pick second point' : 'Pick first point'}`}</span>
        {onGradientPick&&<button type="button" className="pointer-events-auto min-h-9 rounded border border-brepia-overlay-border/25 px-2 focus-visible:ring-2 focus-visible:ring-adam-blue" onClick={onGradientCancel}>Cancel pick</button>}
      </div>}
      {/* Local Suspense boundary — `<Canvas>` re-throws suspension upward
          when any drei loader (e.g. <Environment> fetching city.hdr) is in
          flight. Without this boundary the suspension propagates all the
          way to <Await> inside TanStack's StartClient and tears down the
          entire app subtree. */}
      <Suspense
        fallback={
          <div
            className="h-full w-full"
            style={{ backgroundColor: viewerBackgroundColor }}
          />
        }
      >
        <Canvas className="block h-full w-full" style={onGradientPick || isMobile && visualMoving ? { touchAction: "none" } : undefined}>
          <color attach="background" args={[viewerBackgroundColor]} />
          {isOrthographic ? (
            <OrthographicCamera
              makeDefault
              position={initialIsMobile ? [-100, 150, 100] : [-100, 100, 100]}
              zoom={40}
              near={0.1}
              far={1000}
            />
          ) : (
            <PerspectiveCamera
              makeDefault
              position={initialIsMobile ? [-100, 150, 100] : [-100, 100, 100]}
              fov={45}
              near={0.1}
              far={1000}
            />
          )}
          {/* Stage only provides lighting/shadow here. Its implicit
              animated camera fitting is disabled: it re-ran on resize
              and mode toggles with an exact-fit margin and could leave
              the model cropped, tiny, or the camera inside it.
              CameraFramingController owns framing instead. */}
          {visualMoving && visualEditAllowed && visualMoveMode === 'part' && partModelElement && (
            <VisualPartPointerPicker
              parts={partObjects} selected={selectedPart} enabled
              onSelect={setSelectedPart}
            />
          )}
          <Stage environment={null} intensity={0.6} position={[0, 0, 0]} adjustCamera={false}>
            <Environment files={`${import.meta.env.BASE_URL}city.hdr`} />
            <ambientLight intensity={0.8} />
            <directionalLight position={[5, 5, 5]} intensity={1.2} castShadow />
            <directionalLight position={[-5, 5, 5]} intensity={0.2} />
            <directionalLight position={[-5, 5, -5]} intensity={0.2} />
            <directionalLight position={[0, 5, 0]} intensity={0.2} />
            <directionalLight position={[-5, -5, -5]} intensity={0.6} />
            {visualMoving && visualEditAllowed && visualMoveMode === 'part' && partModelElement
              ? partModelElement
              : visualMoving && visualEditAllowed && modelElement ? (
              <VisualMoveManipulator
                offset={visualMoveDelta}
                axis={visualMoveAxis}
                handleLength={visualMoveHandleLength}
                isMobile={isMobile}
                onAxisChange={setVisualMoveAxis}
                onOffsetChange={setVisualMoveDelta}
                onDraggingChange={setDraggingVisualMove}
                onPinchingChange={setPinchingVisualMove}
                onUserCameraMove={preserveCamera}
              >{modelElement}</VisualMoveManipulator>
            ) : modelElement}
          </Stage>
          {showDimensionBox && modelSizeMm && !measuring && !visualMoving && !onGradientPick && (
            <DimensionBox sizeMm={modelSizeMm} colorMode={colorMode} />
          )}
          {gradientPickPoints?.length && groupCenterOffset ? <GradientPickOverlay points={gradientPickPoints} modelRef={renderedModelRef} offset={groupCenterOffset} /> : null}
          {measuring && isMobile && (
            <MobileMeasurementHandles
              points={measurementPoints}
              modelRef={renderedModelRef}
              autoPlace={autoPlaceMobileLine}
              onPlace={(points) => {
                setMeasurementPoints((previous) => previous.length ? previous : points);
                setAutoPlaceMobileLine(false);
              }}
              onDrag={dragMeasurementEndpoint}
              onDraggingChange={setDraggingMeasurement}
            />
          )}
          {measuring && measurementPoints.map((point, index) => (
            <mesh key={index} position={point} raycast={() => {}}>
              <sphereGeometry args={[0.45, 12, 12]} />
              <meshBasicMaterial color="#fbbf24" depthTest={false} />
            </mesh>
          ))}
          {measuring && measurementMode === "distance" && measurementPoints.length === 2 && distanceLabel && (
            <>
              <Line
                points={[measurementPoints[0], measurementPoints[1]]}
                color="#fbbf24"
                lineWidth={2}
              />
              {!isMobile && <Html
                position={[
                  (measurementPoints[0][0] + measurementPoints[1][0]) / 2,
                  (measurementPoints[0][1] + measurementPoints[1][1]) / 2,
                  (measurementPoints[0][2] + measurementPoints[1][2]) / 2,
                ]}
                center
                style={{ pointerEvents: "none" }}
              >
                <span className={cn("whitespace-nowrap rounded-md border border-amber-300/50 bg-brepia-overlay/85 px-2 py-1 text-xs font-semibold text-brepia-warning-soft shadow-lg", isMobile && "-translate-y-8")}>
                  {distanceLabel}
                </span>
              </Html>}
            </>
          )}
          {measuring && measurementMode === "angle" && measurementPoints.length === 2 && (
            <>
              <Line points={[measurementPoints[0], measurementPoints[1]]}
                color="#22d3ee" lineWidth={2} />
              {angleGuides && (
                <Line points={[measurementPoints[0], angleGuides.horizontalEnd]}
                  color="#94a3b8" lineWidth={1} dashed dashSize={0.7} gapSize={0.45} />
              )}
              {angleGuides && angleGuides.arc.length > 1 && (
                <Line points={angleGuides.arc.map((point) => [...point] as [number,number,number])}
                  color="#fbbf24" lineWidth={2} />
              )}
              {!isMobile && angleLabel && (
                <Html
                  position={angleGuides?.arc.length
                    ? angleGuides.arc[Math.floor(angleGuides.arc.length / 2)]
                    : measurementPoints[0]}
                  center style={{ pointerEvents: "none" }}
                >
                  <span className="whitespace-nowrap rounded-md border border-adam-blue/50 bg-brepia-overlay/85 px-2 py-1 text-xs font-semibold text-brepia-overlay-text shadow-lg">
                    {angleLabel} to horizontal
                  </span>
                </Html>
              )}
            </>
          )}
          {/* <Grid
          position={[0, 0, 0]}
          cellSize={30}
          cellThickness={0.5}
          sectionSize={10}
          sectionColor="gray"
          sectionThickness={0.5}
          fadeDistance={500}
          fadeStrength={1}
          followCamera={false}
          infiniteGrid={true}
        /> */}
          <ViewerControls uprightLocked={uprightLocked} enabled={!onGradientPick && !draggingMeasurement && !draggingVisualMove && !pinchingVisualMove} onUserCameraMove={preserveCamera} radius={framingRadius ?? 1} />
          {framingRadius !== null && (
            <CameraFramingController
              radius={framingRadius}
              autoFit={!cameraManuallyAdjusted}
              fitRequest={fitRequest}
              defaultDirection={defaultCameraDirection}
              fitPadding={VIEWER_FIT_PADDING}
            />
          )}
          {showViewGizmo && (
            <ViewGizmo
              onViewChange={preserveCamera}
              alignment={initialIsMobile ? "top-right" : "bottom-right"}
              // Smaller than drei's default cube. On mobile the centre
              // sits below the expand button (right-3 top-3, 40px) and
              // right of the file-name chip (max-w calc(100%-5rem)), so
              // the ~62px cube overlaps neither; on desktop it clears
              // the bottom toolbar.
              margin={initialIsMobile ? [48, 102] : [56, 108]}
              scale={initialIsMobile ? 0.78 : 0.9}
            />
          )}
        </Canvas>
      </Suspense>
      {/* Light-theme studio vignette (CSS shows it only there). */}
      <div
        aria-hidden="true"
        className="brepia-viewer-vignette pointer-events-none absolute inset-0"
      />

      {visualEditAllowed && visualMoving && !isMobile && (
        <div className={cn("absolute left-2 z-20 flex max-w-[min(90vw,330px)] flex-col rounded-lg border border-brepia-overlay-border/15 bg-brepia-overlay/85 text-brepia-overlay-text shadow-lg", isMobile ? "bottom-12 p-0.5" : "top-14 gap-1.5 p-1.5")}
          data-testid="visual-move-preview">
          {visualMoving && Boolean(partModelElement) && !isMobile && (
            <div className="space-y-1 px-2 pb-1 text-xs">
              <label className="flex items-center gap-2" htmlFor="visual-move-mode">
                Move
                <select id="visual-move-mode" aria-label="Move mode"
                  className="h-9 rounded border border-brepia-overlay-border/20 bg-brepia-overlay px-2" value={visualMoveMode}
                  onChange={event => { setVisualMoveMode(event.target.value as 'whole' | 'part'); setDraggingVisualMove(false); }}>
                  <option value="whole">Whole Model</option>
                  <option value="part" disabled={!partModelElement}>Selected Part</option>
                </select>
              </label>
              {visualMoveMode === 'part' && (
                <div className="space-y-1" data-testid="part-move-controls">
                  <label htmlFor="part-move-selector">Part</label>
                  <select id="part-move-selector" aria-label="Select model part" className="h-9 max-w-full rounded border border-brepia-overlay-border/20 bg-brepia-overlay px-2"
                    value={selectedPart ?? ''} onChange={event => setSelectedPart(Number(event.target.value))}>
                    <option value="" disabled>Select in 3D or choose here</option>
                    {partObjects.map((part, index) => (
                      <option key={index} value={index}>Part {index + 1} ({part.userData.triangleCount} triangles)</option>
                    ))}
                  </select>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" aria-label="Previous model part" title="Previous part"
                      className="flex h-9 w-9 items-center justify-center rounded border border-brepia-overlay-border/20"
                      onClick={() => cycleSelectedPart(-1)}>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="min-w-20 text-center" aria-live="polite">
                      {selectedPart === null ? 'Choose a part' : `Part ${selectedPart + 1} / ${availablePartCount}`}
                    </span>
                    <button type="button" aria-label="Next model part" title="Next part"
                      className="flex h-9 w-9 items-center justify-center rounded border border-brepia-overlay-border/20"
                      onClick={() => cycleSelectedPart(1)}>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="text-brepia-overlay-text/70">Tap a part to select it, then drag its axis handle.</p>
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className="min-h-9 rounded border border-brepia-overlay-border/20 px-2"
                      onClick={resetSelectedPart} disabled={selectedPart === null}>Reset Selected Part</button>
                    <button type="button" className="min-h-9 rounded border border-brepia-overlay-border/20 px-2"
                      onClick={() => setPartOffsets({})}>Reset All Parts</button>
                  </div>
                </div>
              )}
              {visualMoveMode === 'whole' && !partModelElement && partStatus && (
                <p role="status">Individual parts unavailable ({partStatus}).</p>
              )}
            </div>
          )}
          {visualMoving && !isMobile && (
            <div className="space-y-1 px-2 pb-1 text-xs">
              <p>Drag the model or a colored axis marker.</p>
              <div className="flex items-center gap-2">
                <label htmlFor="desktop-move-axis">Axis</label>
                <select id="desktop-move-axis" aria-label="Visual move axis" title="OpenSCAD axes: Z is vertical"
                  className="h-9 rounded border border-brepia-overlay-border/20 bg-brepia-overlay px-2"
                  value={visualMoveAxis}
                  onChange={(event) => setVisualMoveAxis(Number(event.currentTarget.value) as 0 | 1 | 2)}>
                  <option value={0}>X</option><option value={1}>Y</option><option value={2}>Z</option>
                </select>
              </div>
              <p className="font-mono" data-testid="visual-move-offsets">
                Scene X {(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[0].toFixed(1)} / Y {(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[1].toFixed(1)} / Z {(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[2].toFixed(1)}
              </p>
              <p className="text-brepia-warning-soft">Preview only. Source code and exports are unchanged.</p>
              <button type="button" className="min-h-10 rounded border border-brepia-overlay-border/20 px-3"
                onClick={() => {
                  if (visualMoveMode === 'part') resetSelectedPart();
                  else setVisualMoveDelta([0, 0, 0]);
                }}>Reset position</button>
            </div>
          )}
        </div>
      )}
      {visualMoving && isMobile && (
        <div className="absolute right-2 top-16 z-20 flex flex-row gap-1.5" role="group" aria-label="Move axis">
          {(["X", "Y", "Z"] as const).map((label, index) => (
            <button key={label} type="button"
              aria-label={"Move along " + label + " axis"}
              aria-pressed={visualMoveAxis === index}
              onClick={() => setVisualMoveAxis(index as 0 | 1 | 2)}
              className={cn("flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-bold shadow",
                visualMoveAxis === index
                  ? ["border-red-300 bg-red-600 text-white", "border-emerald-300 bg-emerald-600 text-white", "border-blue-300 bg-blue-600 text-white"][index]
                  : "border-brepia-overlay-border/30 bg-brepia-overlay/70 text-brepia-overlay-text")}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        className={cn(
          "absolute bottom-2 left-2 z-10 flex w-20 items-center gap-0.5 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-1 py-1 backdrop-blur-sm sm:w-44 lg:w-56 sm:gap-2 sm:px-2",
        )}
        title="Viewer background brightness"
      >
        <span className="hidden text-[10px] font-medium text-adam-text-primary/70 lg:inline">Background</span>
        <Moon className="h-3 w-3 shrink-0 text-adam-text-primary/70 sm:h-3.5 sm:w-3.5" />
        <Slider
          value={[backgroundLightness]}
          defaultValue={[defaultBackgroundLightness]}
          min={0}
          max={100}
          step={1}
          onValueChange={(values) => setBackgroundLightness(values[0])}
          variant="capsule"
          defaultMarkerStyle="line"
          className="h-6 flex-1"
          aria-label="Viewer background brightness"
        />
        <Sun className="h-3 w-3 shrink-0 text-adam-text-primary/70 sm:h-3.5 sm:w-3.5" />
      </div>


      {/* Above the toolbar, below the path chip and expand button,
          and under them in z-order: the hint must never cover
          viewer controls. */}
      {!gestureHintDismissed && (
        <p className="pointer-events-none absolute bottom-12 left-2 z-[5] flex max-w-[16rem] items-start gap-1 rounded-md border border-brepia-overlay-border/15 bg-brepia-overlay/70 px-2 py-1.5 text-[11px] leading-snug text-brepia-overlay-text/85">
          <span>Drag to rotate · Scroll or pinch to zoom · Tap the cube to change view · Reset view brings the model back</span>
          <button
            type="button"
            aria-label="Dismiss viewer gesture hint"
            className="pointer-events-auto flex h-6 w-6 shrink-0 items-center justify-center rounded text-brepia-overlay-text/70 hover:text-brepia-overlay-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            onClick={dismissGestureHint}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </p>
      )}

      <div
        className={cn(
          "absolute z-10 flex max-w-[calc(100%-5.25rem)] flex-col items-end sm:max-w-[calc(100%-13rem)]",
          initialIsMobile ? "bottom-2 right-2" : "bottom-2 right-9",
        )}
      >
        {/* One compact icon row beside the background-brightness
            control. No text rows over the model: no view-preset pill,
            no dimension strip. Dimensions are the dimension box in
            the 3D view itself plus the info tab. */}
        <div className="flex flex-wrap items-center justify-end gap-0.5 sm:gap-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-7 gap-1 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-0 text-adam-text-primary backdrop-blur-sm sm:w-auto sm:px-2"
            aria-label="Reset view"
            title="Reset view — fit the whole model (double-click the model)"
            data-testid="viewer-fit-toolbar-button"
            disabled={framingRadius === null}
            onClick={resetView}
          >
            <Scan className="h-4 w-4" aria-hidden="true" />
            <span className="hidden text-[11px] font-medium sm:inline">Reset view</span>
          </Button>
          {visualEditAllowed && (
            <Button type="button" size="icon"
              variant={visualMoving ? "secondary" : "ghost"}
              className="h-8 w-7 gap-1 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-0 text-adam-text-primary backdrop-blur-sm sm:w-auto sm:px-2"
              aria-label="Preview visual movement"
              title="Move model or selected part"
              aria-pressed={visualMoving}
              disabled={!!onGradientPick}
              data-testid="viewer-move-toolbar-button"
              onClick={() => {
                setVisualMoving(value => !value);
                setDraggingVisualMove(false);
                setPinchingVisualMove(false);
                setMeasuring(false);
                setVisualMoveDelta([0, 0, 0]);
              }}>
              <Move3D className="h-4 w-4" aria-hidden="true" />
              <span className="hidden text-[11px] font-medium sm:inline">Move</span>
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            variant={measuring ? "secondary" : "ghost"}
            className="h-8 w-7 gap-1 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-0 text-adam-text-primary backdrop-blur-sm sm:w-auto sm:px-2"
            aria-label={measuring ? "Turn off measurement" : "Measure distance or angle"}
            title={measuring ? "Turn off measurement" : "Measure distance or angle"}
            aria-pressed={measuring}
            disabled={!!onGradientPick}
            data-testid="viewer-measure-toolbar-button"
            onClick={() => {
              setVisualMoving(false);
              setVisualMoveDelta([0, 0, 0]);
              setAutoPlaceMobileLine(!measuring && isMobile);
              setDraggingMeasurement(false);
              setMobileMeasurePanelExpanded(true);
              setMeasuring(!measuring);
              setMeasurementPoints([]);
              setSnapNotice(null);
            }}
          >
            <Ruler className="h-4 w-4" aria-hidden="true" />
            <span className="hidden text-[11px] font-medium sm:inline">Measure</span>
          </Button>
          {/* Icon, text, pressed state, and label all describe the
              current state the same way: locked upright (pressed)
              or free rotation. The title names the click action. */}
          <Button
            type="button"
            variant={uprightLocked ? "secondary" : "ghost"}
            className="h-8 w-7 gap-1 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-0 text-adam-text-primary backdrop-blur-sm sm:w-auto sm:px-2"
            aria-label="Keep rotation upright"
            aria-pressed={uprightLocked}
            title={
              uprightLocked
                ? "Rotation is locked upright — click for free rotation"
                : "Free rotation — click to lock upright"
            }
            onClick={() => setUprightLocked((locked) => !locked)}
          >
            {uprightLocked ? (
              <Lock className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Unlock className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden text-[11px] font-medium sm:inline">
              {uprightLocked ? "Keep upright" : "Free rotation"}
            </span>
          </Button>
          <Button
            type="button"
            variant={showViewGizmo ? "secondary" : "ghost"}
            size="icon"
            className="h-8 w-7 gap-1 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-0 text-adam-text-primary backdrop-blur-sm sm:w-auto sm:px-2"
            aria-label={
              showViewGizmo ? "Hide orientation cube" : "Show orientation cube"
            }
            aria-pressed={showViewGizmo}
            title={
              showViewGizmo ? "Hide orientation cube" : "Show orientation cube"
            }
            onClick={() => setShowViewGizmo((visible) => !visible)}
          >
            <Box className="h-4 w-4" aria-hidden="true" />
            <span className="hidden text-[11px] font-medium sm:inline">Cube</span>
          </Button>
          <Button
            type="button"
            variant={showDimensionBox ? "secondary" : "ghost"}
            size="icon"
            className="h-8 w-7 gap-1 rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 px-0 text-adam-text-primary backdrop-blur-sm sm:w-auto sm:px-2"
            aria-label={
              showDimensionBox ? "Hide dimension box" : "Show dimension box"
            }
            aria-pressed={showDimensionBox}
            title={
              showDimensionBox
                ? "Hide dimension box (model width, depth and height in mm)"
                : "Show dimension box (model width, depth and height in mm)"
            }
            data-testid="viewer-dimension-box-toolbar-button"
            onClick={toggleDimensionBox}
          >
            <BoxSelect className="h-4 w-4" aria-hidden="true" />
            <span className="hidden text-[11px] font-medium sm:inline">Size</span>
          </Button>
          {/* The original cube icons (square = orthographic, cube =
              perspective), restored at Tony's request instead of the
              Ortho/Persp text pill. Accessible names and pressed
              state carry the meaning the text used to. */}
          <div
            role="group"
            aria-label="View style"
            className="flex h-8 items-center rounded-full border border-adam-neutral-700/70 bg-adam-background-1/85 p-0.5 backdrop-blur-sm"
          >
            <button
              type="button"
              aria-label="Flat view (true size)"
              aria-pressed={isOrthographic}
              title="Flat view — parallel lines stay parallel, true size"
              onClick={() => setIsOrthographic(true)}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue",
                isOrthographic
                  ? "bg-adam-blue text-brepia-on-accent"
                  : "opacity-70 hover:opacity-100",
              )}
            >
              <OrthographicCube className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="3D view (nearer parts look larger)"
              aria-pressed={!isOrthographic}
              title="3D view — nearer parts look larger"
              onClick={() => setIsOrthographic(false)}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue",
                !isOrthographic
                  ? "bg-adam-blue text-brepia-on-accent"
                  : "opacity-70 hover:opacity-100",
              )}
            >
              <PerspectiveCube className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      </div>
       {visualEditAllowed && visualMoving && isMobile && (
         <div className="relative z-30 flex w-full shrink-0 flex-col border-t border-brepia-overlay-border/15 bg-adam-background-1/95 px-2 py-1 text-xs text-adam-text-primary"
            data-testid="visual-move-mobile-controls">
            {partModelElement && (
              <div className="flex h-10 min-w-0 items-center gap-1"
                data-testid={visualMoveMode === 'part' ? 'part-move-controls' : 'part-move-mode-mobile'}>
                <label className="sr-only" htmlFor="visual-move-mode-mobile">Move mode</label>
                <select id="visual-move-mode-mobile" aria-label="Move mode"
                  className="h-9 w-28 shrink-0 rounded-md border border-brepia-overlay-border/20 bg-adam-background-1 px-1"
                  value={visualMoveMode}
                  onChange={event => {
                    setVisualMoveMode(event.target.value as 'whole' | 'part');
                    setDraggingVisualMove(false);
                  }}>
                  <option value="whole">Whole Model</option>
                  <option value="part">Selected Part</option>
                </select>
                {visualMoveMode === 'part' && (
                  <>
                    <button type="button" aria-label="Previous model part" title="Previous part"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-brepia-overlay-border/20"
                      onClick={() => cycleSelectedPart(-1)}>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <label className="sr-only" htmlFor="part-move-selector-mobile">Part</label>
                    <select id="part-move-selector-mobile" aria-label="Select model part"
                      className="h-9 min-w-0 flex-1 rounded-md border border-brepia-overlay-border/20 bg-adam-background-1 px-1"
                      value={selectedPart ?? ''}
                      onChange={event => setSelectedPart(Number(event.target.value))}>
                      <option value="" disabled>Choose part</option>
                      {partObjects.map((part, index) => (
                        <option key={index} value={index}>Part {index + 1} ({part.userData.triangleCount} triangles)</option>
                      ))}
                    </select>
                    <button type="button" aria-label="Next model part" title="Next part"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-brepia-overlay-border/20"
                      onClick={() => cycleSelectedPart(1)}>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label="Reset All Parts" title="Reset all parts"
                      className="h-9 w-9 shrink-0 rounded-md border border-brepia-overlay-border/20"
                      onClick={() => setPartOffsets({})}>All</button>
                  </>
                )}
              </div>
            )}
            <div className="flex h-10 items-center gap-2">
              <span className="shrink-0 rounded border border-brepia-overlay-border/20 px-2 py-1 font-semibold">{["X", "Y", "Z"][visualMoveAxis]}</span>
             <span className="min-w-0 flex-1 break-words font-mono leading-snug" data-testid="visual-move-offsets">
               Scene X {(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[0].toFixed(1)} / Y {(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[1].toFixed(1)} / Z {(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[2].toFixed(1)}
             </span>
             <button type="button"
               aria-label={visualMoveMode === 'part' ? 'Reset Selected Part' : 'Reset position'}
               title={visualMoveMode === 'part' ? 'Reset selected part' : 'Reset position'}
               className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-brepia-overlay-border/20"
               onClick={() => { if (visualMoveMode === 'part') resetSelectedPart(); else setVisualMoveDelta([0,0,0]); }}><Undo2 className="h-4 w-4" /></button>
             <button type="button"
               aria-label={mobilePrecisionExpanded ? "Hide precision slider" : "Show precision slider"}
               aria-expanded={mobilePrecisionExpanded}
               className="h-9 shrink-0 rounded-md border border-brepia-overlay-border/20 px-2"
               onClick={() => setMobilePrecisionExpanded(current => !current)}>
               {mobilePrecisionExpanded ? "Hide" : "Adjust"}
             </button>
           </div>
           {mobilePrecisionExpanded && (
             <div className="flex min-h-10 items-center gap-2" data-testid="visual-move-mobile-precision">
               <input
                 type="range" min={-50} max={50} step={0.1}
                 aria-label={"Move model along " + ["X", "Y", "Z"][visualMoveAxis] + " axis"}
                 value={Math.max(-50, Math.min(50, (visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[visualMoveAxis]))}
                 onChange={(event) => {
                   const number = Number(event.currentTarget.value);
                    const current = visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta;
                    const next = current.map((value, index) => index === visualMoveAxis ? number : value) as VisualMoveOffset;
                    if (visualMoveMode === 'part') setSelectedPartOffset(next);
                    else setVisualMoveDelta(next);
                 }}
                 className="h-9 min-w-0 flex-1 touch-pan-x accent-[rgb(var(--brepia-slider-strong))]"
               />
               <span className="shrink-0 font-mono tabular-nums">{(visualMoveMode === 'part' ? selectedPartOffset : visualMoveDelta)[visualMoveAxis].toFixed(1)}</span>
             </div>
           )}
         </div>
       )}
       {measuring && (
       <div className={isMobile
           ? cn("relative z-10 flex w-full shrink-0 flex-col gap-1 border-t border-brepia-overlay-border/10 bg-adam-background-1/95 px-2 py-1.5",
               mobileMeasurePanelExpanded ? "h-36" : "h-14")
           : "absolute bottom-14 left-2 z-10 flex max-w-[min(92vw,340px)] flex-col gap-1.5"}>
         {isMobile && !mobileMeasurePanelExpanded ? (
           <button
             type="button"
             aria-label="Show measurement controls"
             aria-expanded={false}
             onClick={() => setMobileMeasurePanelExpanded(true)}
             className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-amber-300/30 bg-brepia-overlay/65 px-3 py-1.5 text-left text-sm text-brepia-overlay-text"
           >
             <Ruler className="h-4 w-4 shrink-0 text-brepia-warning" />
             <span className="shrink-0 font-semibold">{measurementMode === "distance" ? "Distance" : "Angle"}</span>
             <span className="min-w-0 flex-1 break-words leading-snug text-brepia-warning-soft">
               {measurementMode === "distance" ? distanceLabel ?? "Place a dimension" : angleLabel ? angleLabel + " to horizontal" : "Place an angle"}
             </span>
             <ChevronUp className="h-4 w-4 shrink-0" />
           </button>
         ) : (
         <>
         <div className="flex min-h-11 flex-nowrap items-center gap-1.5 overflow-x-auto">
          {measuring && (
            <>
              <select
                aria-label="Measurement mode"
                title="Choose distance or two-point inclination to the horizontal plane"
                value={measurementMode}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (next !== "distance" && next !== "angle") return;
                  setMeasurementMode(next);
                  setAutoPlaceMobileLine(measuring && isMobile);
                  setDraggingMeasurement(false);
                  setMeasurementPoints([]);
                  setSnapNotice(null);
                }}
                className="h-11 min-w-0 rounded-full border border-brepia-overlay-border/20 bg-adam-background-1/95 px-2.5 text-xs text-adam-text-primary"
              >
                <option value="distance">Distance</option>
                <option value="angle">Angle</option>
              </select>
              {measurementMode === "distance" && (
                <select
                  aria-label="Distance unit"
                  title="Assumes one OpenSCAD model unit is one millimetre"
                  value={distanceUnit}
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    if (next === "mm" || next === "cm" || next === "m") {
                      setDistanceUnit(next);
                    }
                  }}
                  className="h-11 min-w-0 rounded-full border border-brepia-overlay-border/20 bg-adam-background-1/95 px-2.5 text-xs text-adam-text-primary"
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="m">m</option>
                </select>
              )}
              {measurementMode === "distance" && (
                <span className="shrink-0 text-[10px] text-brepia-overlay-text/70" title="Assumes one OpenSCAD unit is one millimetre">
                  1u = 1mm
                </span>
              )}
            </>
          )}
        </div>
        {measuring && (
           <div className="flex min-h-11 flex-nowrap items-center gap-1.5 overflow-x-auto">
             {isMobile && (
               <Button
                 type="button"
                 size="sm"
                 variant="ghost"
                 className="h-11 shrink-0 gap-1 rounded-full border border-amber-300/30 bg-adam-background-1/90 px-2.5"
                 aria-label="Hide measurement controls"
                 aria-expanded={true}
                 onClick={() => setMobileMeasurePanelExpanded(false)}
               >
                 <ChevronDown className="h-4 w-4" />
                 Hide
               </Button>
             )}
             <Button
               type="button"
               size="sm"
               variant={snapping ? "secondary" : "ghost"}
              className="h-11 rounded-full border border-brepia-overlay-border/20 bg-adam-background-1/90 px-3"
              aria-label="Snap to corners and edges"
              aria-pressed={snapping}
              onClick={() => setSnapping((enabled) => !enabled)}
              title="Use real sharp feature corners and edges, not face-triangulation lines"
            >
              Snap {snapping ? "on" : "off"}
            </Button>
            {measurementPoints.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-11 gap-1 rounded-full border border-brepia-overlay-border/20 bg-adam-background-1/90 px-3"
                aria-label="Undo last measurement point"
                onClick={() => {
                  setMeasurementPoints((points) => points.slice(0, -1));
                  setSnapNotice(null);
                }}
              >
                <Undo2 className="h-4 w-4" />
                Undo
              </Button>
            )}
            {measurementPoints.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-11 gap-1 rounded-full border border-brepia-overlay-border/20 bg-adam-background-1/90 px-3"
                aria-label="Clear measurement"
                onClick={() => {
                  setAutoPlaceMobileLine(false);
                  setDraggingMeasurement(false);
                  setMeasurementPoints([]);
                  setSnapNotice(null);
                }}
              >
                <X className="h-4 w-4" />
                Clear
              </Button>
            )}
          </div>
        )}
        {measuring && (
          <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-1.5">
            <p role="status" className="min-w-0 flex-1 break-words rounded-md bg-brepia-overlay/80 px-2 py-1 text-xs leading-snug text-brepia-overlay-text">
              {measurementMode === "distance"
                ? measurementPoints.length === 0
                  ? "Tap the first point on the model"
                  : measurementPoints.length === 1
                    ? "Tap the second point on the model"
                    : distanceLabel + (isMobile
                        ? " - drag the endpoints to adjust"
                        : " - tap again to start a new measurement")
                : measurementPoints.length === 0
                  ? "Tap the first angle reference point"
                  : measurementPoints.length === 1
                    ? "Tap the second angle point"
                    : angleLabel
                      ? angleLabel + " to horizontal" + (isMobile
                          ? " - drag the endpoints to adjust"
                          : " - tap again to start a new angle")
                      : "Angle undefined - tap to start again"}
            </p>
             {snapNotice && (
               <span className="shrink-0 rounded-md bg-brepia-overlay/75 px-2 py-1 text-[10px] text-brepia-warning-soft">
                 {snapNotice}
               </span>
             )}
           </div>
         )}
         </>
         )}
       </div>
       )}


    </div>
  );
}

function hexColorToLightness(color: string) {
  const normalized = color.trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(normalized)) {
    return 23;
  }

  const value = Number.parseInt(normalized, 16);
  const red = (value >> 16) & 0xff;
  const green = (value >> 8) & 0xff;
  const blue = value & 0xff;
  return Math.round(((red + green + blue) / 3 / 255) * 100);
}

