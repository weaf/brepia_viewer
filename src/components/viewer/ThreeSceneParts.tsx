import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  ArcballControls,
  OrbitControls,
  Line,
  Html,
} from "@react-three/drei";
import * as THREE from "three";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ModelPoint } from "@/lib/measureDistance";
import { scadAxisToViewerDirection, scadToViewerOffset, type VisualMoveOffset } from "@/lib/visualMoveAxes";
import {
  clipPlanes,
  orthographicFitDistance,
  orthographicFitZoom,
  perspectiveFitDistance,
  resizedOrthographicZoom,
  zoomLimits,
} from "@/lib/cameraFraming";

// Subcomponents of ThreeScene, split out to keep the scene component
// focused on state and layout. Behavior is unchanged.

export function GradientPickOverlay({points, modelRef, offset}: {points: ModelPoint[]; modelRef: React.RefObject<THREE.Group | null>; offset: THREE.Vector3}) {
  const overlay = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!overlay.current || !modelRef.current) return;
    modelRef.current.updateWorldMatrix(true, false);
    overlay.current.matrix.copy(modelRef.current.matrixWorld);
    overlay.current.matrixWorldNeedsUpdate = true;
  });
  const local = points.map(p => new THREE.Vector3(...p).add(offset).toArray() as ModelPoint);
  return <group ref={overlay} matrixAutoUpdate={false}>
    {local.map((p, i) => <group key={i} position={p}>
      <mesh raycast={() => {}} renderOrder={20}><sphereGeometry args={[0.7, 16, 16]} /><meshBasicMaterial color="#00a6ff" depthTest={false} /></mesh>
      <Html center style={{pointerEvents:'none'}}><span data-testid="gradient-picked-point" className="rounded bg-adam-blue px-1 text-xs font-bold text-white">{i+1}</span></Html>
    </group>)}
    {local.length===2&&<Line points={local} color="#00a6ff" lineWidth={3} depthTest={false} raycast={() => {}} />}
  </group>;
}

type ControlsWithTarget = {
  target: THREE.Vector3;
  update: () => void;
};

function asControls(value: unknown): ControlsWithTarget | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<ControlsWithTarget>;
  return candidate.target instanceof THREE.Vector3 &&
    typeof candidate.update === "function"
    ? (candidate as ControlsWithTarget)
    : null;
}

/**
 * Owns camera framing: instant, deterministic fits instead of the
 * animated implicit fitting that used to re-run on mode/resize changes
 * and could leave the model cropped, tiny, or the camera inside it.
 *
 * - On mount, on projection switch, and when the model size changes
 *   while the user has not framed manually (`autoFit`), the whole model
 *   is fitted with margin, preserving the current viewing direction.
 * - On viewport resize with `autoFit`, refit to the new size; with a
 *   manual framing, scale the ortho zoom so the same world height
 *   stays visible (expanded view / measure panel / rotation).
 * - `fitRequest` increments (Fit/Reset button, double-click) reset to
 *   the default direction, centered, fitted.
 * - Mode toggles (measure, move, wireframe-style previews) never touch
 *   the camera by themselves.
 */
export function CameraFramingController({
  radius,
  autoFit,
  fitRequest,
  defaultDirection,
}: {
  radius: number;
  autoFit: boolean;
  fitRequest: number;
  defaultDirection: readonly [number, number, number];
}) {
  const camera = useThree((state) => state.camera);
  const rawControls = useThree((state) => state.controls);
  const controls = asControls(rawControls);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const lastDirection = useRef(new THREE.Vector3(...defaultDirection).normalize());
  const lastSize = useRef<{ width: number; height: number } | null>(null);
  const fittedCamera = useRef<THREE.Camera | null>(null);
  const handledFitRequest = useRef(0);

  const applyFit = useCallback(
    (direction: THREE.Vector3, resetUp: boolean) => {
      if (size.width < 10 || size.height < 10) return;
      const dir = direction.lengthSq() > 1e-9
        ? direction.clone().normalize()
        : new THREE.Vector3(...defaultDirection).normalize();
      let distance: number;
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = orthographicFitZoom(radius, size);
        distance = orthographicFitDistance(radius);
      } else if (camera instanceof THREE.PerspectiveCamera) {
        camera.zoom = 1;
        distance = perspectiveFitDistance(radius, size, camera.fov);
      } else {
        return;
      }
      camera.position.copy(dir).multiplyScalar(distance);
      if (resetUp) camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
      const { near, far } = clipPlanes(distance, radius);
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (controls) {
        controls.target.set(0, 0, 0);
        controls.update();
      }
      lastDirection.current.copy(dir);
      fittedCamera.current = camera;
      invalidate();
    },
    [camera, controls, size, radius, defaultDirection, invalidate],
  );

  // Explicit Fit/Reset: default direction, centered, fitted, and
  // auto-fit re-arms (the caller clears the manual flag).
  useEffect(() => {
    if (fitRequest === 0 || fitRequest === handledFitRequest.current) return;
    handledFitRequest.current = fitRequest;
    applyFit(new THREE.Vector3(...defaultDirection), true);
  }, [fitRequest, applyFit, defaultDirection]);

  // First fit for this camera instance (mount or ortho/perspective
  // switch, which remounts the camera at an arbitrary default zoom).
  // Preserve the direction the user was looking from.
  useEffect(() => {
    if (fittedCamera.current === camera) return;
    applyFit(lastDirection.current, false);
  }, [camera, applyFit]);

  // Model size changed (new model, parameter render): refit only while
  // the user has not taken over the framing.
  const lastRadius = useRef<number | null>(null);
  useEffect(() => {
    if (lastRadius.current === radius) return;
    const first = lastRadius.current === null;
    lastRadius.current = radius;
    if (!first && autoFit) applyFit(lastDirection.current, false);
  }, [radius, autoFit, applyFit]);

  // Viewport resize (expanded view, measure panel, rotation, window).
  useEffect(() => {
    const previous = lastSize.current;
    lastSize.current = { width: size.width, height: size.height };
    if (!previous || (previous.width === size.width && previous.height === size.height)) {
      return;
    }
    if (autoFit) {
      applyFit(lastDirection.current, false);
    } else if (camera instanceof THREE.OrthographicCamera) {
      const zoom = resizedOrthographicZoom(camera.zoom, previous, size);
      if (zoom !== null) {
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
        invalidate();
      }
    }
  }, [size, autoFit, applyFit, camera, invalidate]);

  // Track the live viewing direction (for projection switches) and keep
  // near/far planes bracketing the model at any dolly distance.
  useFrame(() => {
    const target = controls?.target ?? new THREE.Vector3();
    const offset = camera.position.clone().sub(target);
    const distance = offset.length();
    if (distance > 1e-6) lastDirection.current.copy(offset).normalize();
    if (camera instanceof THREE.OrthographicCamera ||
        camera instanceof THREE.PerspectiveCamera) {
      const { near, far } = clipPlanes(distance, radius);
      if (Math.abs(camera.near - near) / near > 0.25 ||
          Math.abs(camera.far - far) / far > 0.25) {
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}

export function ViewerControls({ uprightLocked, enabled, onUserCameraMove, radius }: { uprightLocked: boolean; enabled: boolean; onUserCameraMove: () => void; radius: number }) {
  const camera = useThree((state) => state.camera);
  const rawControls = useThree((state) => state.controls);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    if (!uprightLocked) return;

    // ArcballControls allows the camera's up vector to roll freely. When the
    // user switches to the Mesh-style locked interaction, restore canonical
    // world-up before OrbitControls takes over so Top/Bottom and the view gizmo
    // stay deterministic instead of preserving an already-rolled frame.
    camera.up.set(0, 1, 0);
    camera.lookAt(asControls(rawControls)?.target ?? new THREE.Vector3());
    camera.updateMatrixWorld();
    invalidate();
  }, [camera, rawControls, invalidate, uprightLocked]);

  // Limits relative to the model size: zooming out cannot make the
  // model vanish and dollying cannot strand the camera far away,
  // whatever the model's absolute scale is.
  const { minZoom, maxZoom } = zoomLimits(orthographicFitZoom(radius, size));
  const minDistance = Math.max(radius * 0.1, 0.01);
  const maxDistance = Math.max(radius * 40, 10);

  if (uprightLocked) {
    return <OrbitControls makeDefault enabled={enabled} onStart={onUserCameraMove} minZoom={minZoom} maxZoom={maxZoom} minDistance={minDistance} maxDistance={maxDistance} />;
  }

  return <ArcballControls makeDefault enabled={enabled} onStart={onUserCameraMove} minZoom={minZoom} maxZoom={maxZoom} minDistance={minDistance} maxDistance={maxDistance} />;
}

// Preserve the small visible gizmo ball, but let a finger grab it from a
// minimum 60px-wide target. A transparent material still participates in
// Three.js raycasting; depth/color writes remain disabled. Screen-space sizing
// is updated during camera zoom rather than requiring model recompilation.
function MobileMoveTouchTarget({
  position, visibleRadius, onPointerDown,
}: {
  position: VisualMoveOffset;
  visibleRadius: number;
  onPointerDown: (event: ThreeEvent<PointerEvent>) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const center = useMemo(() => new THREE.Vector3(), []);
  const parentScale = useMemo(() => new THREE.Vector3(1, 1, 1), []);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh || !mesh.parent || size.height <= 0) return;
    mesh.updateWorldMatrix(true, false);
    mesh.getWorldPosition(center);
    mesh.parent.getWorldScale(parentScale);
    const worldPerPixel = camera instanceof THREE.OrthographicCamera
      ? Math.abs(camera.top - camera.bottom) / Math.max(0.01, camera.zoom) / size.height
      : camera instanceof THREE.PerspectiveCamera
        ? 2 * center.distanceTo(camera.position) *
          Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) /
          (Math.max(0.01, camera.zoom) * size.height)
        : 0;
    const parentMinScale = Math.max(0.001, Math.min(
      Math.abs(parentScale.x), Math.abs(parentScale.y), Math.abs(parentScale.z),
    ));
    // The 30px screen-space minimum must hold even when the visible ball
    // is only a few pixels wide (small mobile canvas / zoomed out), so it
    // is not capped relative to visibleRadius. The target stays bounded
    // on screen by construction: 60px across at any zoom level, which a
    // fingertip landing beside the ball still reliably hits.
    const radius = Math.max(
      visibleRadius * 1.15,
      (30 * worldPerPixel) / parentMinScale,
    );
    mesh.scale.setScalar(radius);
  });

  return (
    <mesh ref={meshRef} position={position} onPointerDown={onPointerDown}>
      <sphereGeometry args={[1, 16, 12]} />
      <meshBasicMaterial transparent opacity={0} depthTest={false}
        depthWrite={false} colorWrite={false} />
    </mesh>
  );
}

// R3F's primitive-backed event registrations can be lost when the SAME mesh
// Object3D is reparented between its selected gizmo and ordinary part group.
// Select via the actual live mesh transforms before R3F processes a drag.
// This is preview-only; it never changes source or exported geometry.
export function VisualPartPointerPicker({
  parts, selected, enabled, onSelect,
}: {
  parts: readonly THREE.Group[];
  selected: number | null;
  enabled: boolean;
  onSelect: (index: number) => void;
}) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    if (!enabled || parts.length < 2) return;
    const canvas = gl.domElement;
    const pointer = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0 ||
          event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) return;
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      );
      parts.forEach(part => part.updateWorldMatrix(true, true));
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects([...parts], true);
      const target = hits.find(hit => hit.object instanceof THREE.Mesh);
      if (!target) return;
      let owner: THREE.Object3D | null = target.object;
      let index = -1;
      while (owner && index < 0) {
        index = parts.indexOf(owner as THREE.Group);
        owner = owner.parent;
      }
      if (index < 0 || index === selected) return;
      // A selection tap must not start a drag on the previously selected
      // component (or move the orbit camera) in the same pointer event.
      event.preventDefault();
      event.stopImmediatePropagation();
      onSelect(index);
    };
    canvas.addEventListener("pointerdown", onPointerDown, true);
    return () => canvas.removeEventListener("pointerdown", onPointerDown, true);
  }, [camera, enabled, gl, onSelect, parts, selected]);
  return null;
}

export type ModelSurfacePointer = {
  point: THREE.Vector3;
  pointer: THREE.Vector2;
  camera: THREE.Camera;
  ray: THREE.Ray;
};

// Mobile handles live in screen space (44 px) but remain anchored to 3D
// surface points. Native pointer capture keeps a dragged handle responsive
// even when a finger leaves the small model or handle target.
export function MobileMeasurementHandles({
  points,
  modelRef,
  autoPlace,
  onPlace,
  onDrag,
  onDraggingChange,
}: {
  points: ModelPoint[];
  modelRef: React.RefObject<THREE.Group | null>;
  autoPlace: boolean;
  onPlace: (points: ModelPoint[]) => void;
  onDrag: (index: number, sample: ModelSurfacePointer) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const draggingRef = useRef<number | null>(null);
  const placementPendingRef = useRef(false);

  useEffect(() => {
    if (!autoPlace) placementPendingRef.current = false;
  }, [autoPlace]);

  const raycastModel = useCallback((clientX: number, clientY: number) => {
    const model = modelRef.current;
    const bounds = gl.domElement.getBoundingClientRect();
    if (!model || bounds.width <= 0 || bounds.height <= 0) return null;
    const pointer = new THREE.Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    model.updateWorldMatrix(true, true);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(model, true)[0];
    return hit ? {
      point: hit.point.clone(),
      pointer,
      camera,
      ray: raycaster.ray.clone(),
    } : null;
  }, [camera, gl, modelRef]);

  useFrame(() => {
    if (!autoPlace || placementPendingRef.current || points.length > 0) return;
    const bounds = gl.domElement.getBoundingClientRect();
    if (bounds.width < 40 || bounds.height < 40) return;
    const sample = (x: number) => raycastModel(
      bounds.left + bounds.width * x,
      bounds.top + bounds.height * 0.47,
    );
    // Select two surface locations near the center of the visible model.
    // Do not create measurements at invented coordinates if raycasts miss.
    const left = sample(0.42);
    const right = sample(0.58);
    if (!left || !right || left.point.distanceTo(right.point) < 0.01) return;
    placementPendingRef.current = true;
    onPlace([
      left.point.toArray() as ModelPoint,
      right.point.toArray() as ModelPoint,
    ]);
  });

  const moveHandle = (index: number, clientX: number, clientY: number) => {
    const hit = raycastModel(clientX, clientY);
    if (hit) onDrag(index, hit);
  };
  const stopDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingRef.current === null) return;
    draggingRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onDraggingChange(false);
  };

  if (points.length !== 2) return null;
  return (
    <>
      {points.map((point, index) => (
        <Html key={index} position={point} center
          style={{ pointerEvents: "none" }} zIndexRange={[100, 0]}>
          <button
            type="button"
            aria-label={`Drag measurement endpoint ${index + 1}`}
            title={`Drag endpoint ${index + 1} to a corner or edge`}
            className="flex h-11 w-11 touch-none items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"
            style={{ pointerEvents: "auto", touchAction: "none" }}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              draggingRef.current = index;
              event.currentTarget.setPointerCapture(event.pointerId);
              onDraggingChange(true);
            }}
            onPointerMove={(event) => {
              if (draggingRef.current !== index) return;
              event.preventDefault();
              event.stopPropagation();
              moveHandle(index, event.clientX, event.clientY);
            }}
            onPointerUp={(event) => {
              event.stopPropagation();
              moveHandle(index, event.clientX, event.clientY);
              stopDrag(event);
            }}
            onPointerCancel={stopDrag}
            onLostPointerCapture={() => {
              if (draggingRef.current === index) {
                draggingRef.current = null;
                onDraggingChange(false);
              }
            }}
          >
            <span aria-hidden="true"
              className="block h-5 w-5 rounded-full border-2 border-white bg-amber-400 shadow-[0_0_0_2px_rgba(0,0,0,.65)]" />
          </button>
        </Html>
      ))}
    </>
  );
}



// Both desktop and mobile use the same captured R3F pointer gesture.
// A click on an arrow selects its axis and immediately starts the drag;
// a drag from the model surface uses the previously selected axis.
export function VisualMoveManipulator({
  children,
  offset,
  basePosition = [0,0,0],
  axis,
  handleLength,
  isMobile,
  mobileTouchGain = 2,
  onAxisChange,
  onOffsetChange,
  onDraggingChange,
  onPinchingChange,
  onUserCameraMove,
}: {
  children: React.ReactNode;
  offset: VisualMoveOffset;
  basePosition?: [number, number, number];
  axis: 0 | 1 | 2;
  handleLength: number;
  isMobile: boolean;
  mobileTouchGain?: number;
  onAxisChange: (axis: 0 | 1 | 2) => void;
  onOffsetChange: (offset: VisualMoveOffset) => void;
  onDraggingChange: (dragging: boolean) => void;
  onPinchingChange: (pinching: boolean) => void;
  onUserCameraMove: () => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const controls = useThree((state) => state.controls);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  type Capture = {
    setPointerCapture: (id: number) => void;
    hasPointerCapture: (id: number) => boolean;
    releasePointerCapture: (id: number) => void;
  };
  const dragRef = useRef<{
    pointerId: number;
    capture: Capture;
    axis: 0 | 1 | 2;
    x: number;
    y: number;
    initialOffset: VisualMoveOffset;
    axisPixelsX: number;
    axisPixelsY: number;
    fallbackUnitsPerPixel: number;
  } | null>(null);
  const controlsRef = useRef<{ controls: { enabled: boolean }; wasEnabled: boolean } | null>(null);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const pinchControlsRef = useRef<{ enabled: boolean; wasEnabled: boolean } | null>(null);
  type DragStartEvent = {
    button: number;
    isPrimary: boolean;
    pointerId: number;
    clientX: number;
    clientY: number;
    target: EventTarget | null;
    stopPropagation: () => void;
    nativeEvent: PointerEvent;
  };
  const dragStartRef = useRef<((event: DragStartEvent, axis: 0 | 1 | 2) => void) | null>(null);

  const endDrag = useCallback((pointerId: number) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    dragRef.current = null;
    if (drag.capture.hasPointerCapture(pointerId)) {
      drag.capture.releasePointerCapture(pointerId);
    }
    if (controlsRef.current) {
      controlsRef.current.controls.enabled = controlsRef.current.wasEnabled;
      controlsRef.current = null;
    }
    onDraggingChange(false);
  }, [onDraggingChange]);

  // Native pointer listeners survive React re-renders and raycast changes when
  // the model moves away from the original touch point. The first finger drags
  // the model; a second touch cancels that drag and switches to camera pinch zoom.
  useEffect(() => {
    const canvas = gl.domElement;
    canvas.dataset.moveCameraZoom = String(camera.zoom);
    const touches = touchPointsRef.current;
    const distanceBetweenTouches = () => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const onDown = (event: PointerEvent) => {
      if (!isMobile || event.pointerType !== "touch") return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2) {
        if (dragRef.current) endDrag(dragRef.current.pointerId);
        const active = controls as { enabled: boolean } | null;
        if (active) {
          pinchControlsRef.current = { enabled: active.enabled, wasEnabled: active.enabled };
          active.enabled = false;
        }
        pinchRef.current = {
          distance: Math.max(1, distanceBetweenTouches()),
          zoom: camera.zoom,
        };
        onPinchingChange(true);
        onUserCameraMove();
      }
    };
    const onMove = (event: PointerEvent) => {
      if (isMobile && event.pointerType === "touch" && touches.has(event.pointerId)) {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }
      const pinch = pinchRef.current;
      if (isMobile && pinch && touches.size >= 2) {
        if (event.cancelable) event.preventDefault();
        camera.zoom = THREE.MathUtils.clamp(
          pinch.zoom * distanceBetweenTouches() / pinch.distance,
          0.01,
          1000,
        );
        camera.updateProjectionMatrix();
        canvas.dataset.moveCameraZoom = String(camera.zoom);
        invalidate();
        return;
      }
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (event.cancelable) event.preventDefault();
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const axisLengthSquared = drag.axisPixelsX ** 2 + drag.axisPixelsY ** 2;
      const displacement = axisLengthSquared >= 16
        ? (dx * drag.axisPixelsX + dy * drag.axisPixelsY) / axisLengthSquared
        : -dy * drag.fallbackUnitsPerPixel;
      const next = [...drag.initialOffset] as VisualMoveOffset;
      // A mobile finger has less travel than a mouse; use a predictable,
      // continuous gain rather than rounding or repeated step increments.
      // Whole-model Move keeps the accepted fast touch gain. Individual
      // components use a finer gain so a short finger drag does not
      // throw the selected component off a small mobile viewport.
      next[drag.axis] += displacement * (isMobile ? mobileTouchGain : 1);
      onOffsetChange(next);
    };
    const onEnd = (event: PointerEvent) => {
      if (dragRef.current?.pointerId === event.pointerId) endDrag(event.pointerId);
      touches.delete(event.pointerId);
      // Ignore the remaining finger until it lifts: no surprise second drag.
      if (pinchRef.current && touches.size === 0) {
        pinchRef.current = null;
        if (pinchControlsRef.current) {
          pinchControlsRef.current.enabled = pinchControlsRef.current.wasEnabled;
          pinchControlsRef.current = null;
        }
        onPinchingChange(false);
      }
    };
    canvas.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, { capture: true, passive: false });
    window.addEventListener("pointerup", onEnd, true);
    window.addEventListener("pointercancel", onEnd, true);
    return () => {
      canvas.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
      if (dragRef.current) endDrag(dragRef.current.pointerId);
      if (pinchControlsRef.current) {
        pinchControlsRef.current.enabled = pinchControlsRef.current.wasEnabled;
        pinchControlsRef.current = null;
      }
      touches.clear();
      pinchRef.current = null;
    };
  }, [camera, controls, endDrag, gl, invalidate, isMobile, mobileTouchGain, onOffsetChange, onPinchingChange, onUserCameraMove]);

  // Screen-space hit test for the selected axis ball on mobile. Raycasting
  // the invisible touch sphere proved unreliable when other geometry or
  // overlays sit between the finger and the gizmo, so a touch within 36px
  // of the ball's projected position starts the drag directly. Listening
  // in the window capture phase runs before canvas-level pickers; real
  // controls (buttons, inputs, dialogs) keep their touches, and a second
  // finger still falls through to the pinch handling above.
  useEffect(() => {
    if (!isMobile) return;
    const canvas = gl.domElement;
    const onWindowPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || event.button !== 0 || !event.isPrimary) return;
      if (dragRef.current || pinchRef.current || touchPointsRef.current.size > 0) return;
      const target = event.target;
      if (target instanceof Element &&
          target.closest('button, input, select, textarea, a, [role="dialog"]')) return;
      const model = groupRef.current;
      if (!model) return;
      const rect = canvas.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) return;
      model.updateWorldMatrix(true, false);
      const direction = new THREE.Vector3(...scadAxisToViewerDirection(axis))
        .multiplyScalar(handleLength);
      const ball = model.localToWorld(direction).project(camera);
      const ballX = rect.left + (ball.x * 0.5 + 0.5) * rect.width;
      const ballY = rect.top + (-ball.y * 0.5 + 0.5) * rect.height;
      if (Math.hypot(event.clientX - ballX, event.clientY - ballY) > 36) return;
      event.stopPropagation();
      if (event.cancelable) event.preventDefault();
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      dragStartRef.current?.({
        button: event.button,
        isPrimary: event.isPrimary,
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        target: canvas,
        stopPropagation: () => {},
        nativeEvent: event,
      }, axis);
    };
    window.addEventListener("pointerdown", onWindowPointerDown, true);
    return () => window.removeEventListener("pointerdown", onWindowPointerDown, true);
  }, [axis, camera, gl, handleLength, isMobile]);

  const startDrag = (event: DragStartEvent, chosenAxis: 0 | 1 | 2) => {
    if (event.button !== 0 || !event.isPrimary ||
        dragRef.current || pinchRef.current || touchPointsRef.current.size > 1) return;
    const model = groupRef.current;
    if (!model) return;
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    model.updateWorldMatrix(true, false);
    const origin = model.localToWorld(new THREE.Vector3());
    const direction = new THREE.Vector3(...scadAxisToViewerDirection(chosenAxis));
    const screenOrigin = origin.clone().project(camera);
    const screenEnd = origin.clone().add(direction).project(camera);
    const axisPixelsX = (screenEnd.x - screenOrigin.x) * size.width / 2;
    const axisPixelsY = (screenOrigin.y - screenEnd.y) * size.height / 2;
    const fallbackUnitsPerPixel = camera instanceof THREE.OrthographicCamera
      ? Math.abs(camera.top - camera.bottom) / (camera.zoom * size.height)
      : camera instanceof THREE.PerspectiveCamera
        ? 2 * origin.distanceTo(camera.position) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / size.height
        : 1 / size.height;
    const capture = event.target as unknown as Capture;
    dragRef.current = {
      pointerId: event.pointerId, capture, axis: chosenAxis,
      x: event.clientX, y: event.clientY,
      initialOffset: [...offset] as VisualMoveOffset,
      axisPixelsX, axisPixelsY, fallbackUnitsPerPixel,
    };
    const activeControls = controls as { enabled: boolean } | null;
    if (activeControls) {
      controlsRef.current = { controls: activeControls, wasEnabled: activeControls.enabled };
      activeControls.enabled = false;
    }
    onAxisChange(chosenAxis);
    onDraggingChange(true);
    onUserCameraMove();
    capture.setPointerCapture(event.pointerId);
  };
  dragStartRef.current = startDrag;

  const arrowColors = ["#ff5959", "#43e6a2", "#4887ff"];
  const axisDirections: VisualMoveOffset[] = ([0, 1, 2] as const).map((axisIndex) =>
    scadAxisToViewerDirection(axisIndex).map((coordinate) => coordinate * handleLength) as VisualMoveOffset,
  );

  return (
    <group ref={groupRef} position={new THREE.Vector3(...basePosition).add(new THREE.Vector3(...scadToViewerOffset(offset))).toArray()}
      onPointerDown={(event) => startDrag(event, axis)}
      onPointerCancel={(event) => endDrag(event.pointerId)}
      onLostPointerCapture={(event) => endDrag(event.pointerId)}
    >
      {children}
      {axisDirections.map((direction, i) => {
        if (isMobile && i !== axis) return null;
        const selected = i === axis;
        const axisIndex = i as 0 | 1 | 2;
        return (
          <group key={i}>
            <Line points={[[0, 0, 0], direction]} color={arrowColors[i]}
              lineWidth={selected ? 4 : 2.5} raycast={() => {}} />
            <mesh position={direction}
              onPointerDown={(event) => startDrag(event, axisIndex)}
              onPointerOver={() => { if (!isMobile) document.body.style.cursor = "grab"; }}
              onPointerOut={() => { if (!isMobile) document.body.style.cursor = ""; }}
            >
              <sphereGeometry args={[Math.max(0.7, handleLength * 0.085), 16, 12]} />
              <meshBasicMaterial color={arrowColors[i]} depthTest={false}
                transparent opacity={selected ? 1 : 0.8} />
            </mesh>
            {isMobile && (
              <MobileMoveTouchTarget position={direction}
                visibleRadius={Math.max(0.7, handleLength * 0.085)}
                onPointerDown={(event) => startDrag(event, axisIndex)} />
            )}
          </group>
        );
      })}
    </group>
  );
}

