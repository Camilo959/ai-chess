"use client";

import { Canvas, invalidate, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MathUtils, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3, type DirectionalLight, type Group } from "three";
import { reconcile, squareToXZ, xzToSquare, type Color, type PieceState } from "@/lib/position";
import { BOARD_SIZE, createBoardTexture, WOOD } from "./boardTexture";
import { pieceGeometry } from "./pieces";
import type { BoardProps } from "./types";
import { useSelection } from "./useSelection";

const MOVE_MS = 260;
const LAND_MS = 140;
const CAPTURE_MS = 200;
const CAMERA_MS = 350;
const THICKNESS = 0.3;
/** Altura a la que flota la pieza sostenida. */
const HOLD_HEIGHT = 0.45;
const GROUND = new Plane(new Vector3(0, 1, 0), 0);

const PIECE_COLOR: Record<Color, string> = { w: "#ead8b4", b: "#2f2623" };
const MARK = { last: "#f2c14e", selected: "#f7dc8a", check: "#c4281c" };

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Coloca la cámara a la distancia justa para que el tablero llene el lienzo. */
function frameBoard(camera: PerspectiveCamera, elevation: number, side: 1 | -1) {
  const half = BOARD_SIZE / 2;
  const corners: Vector3[] = [];
  for (const x of [-half, half]) {
    for (const z of [-half, half]) corners.push(new Vector3(x, -THICKNESS, z));
    // Altura de la pieza más alta en las filas de los extremos.
    for (const z of [-3.6, 3.6]) corners.push(new Vector3(x * 0.87, 1.5, z));
  }
  const direction = new Vector3(0, Math.sin(elevation), Math.cos(elevation) * side);
  const target = new Vector3(0, 0, 0);
  const tan = Math.tan(MathUtils.degToRad(camera.fov / 2));
  let distance = 20;

  for (let i = 0; i < 12; i++) {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const corner of corners) {
      const p = corner.clone().project(camera);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const centerY = (minY + maxY) / 2;
    target.z -= (side * centerY * distance * tan) / Math.sin(elevation);
    distance *= Math.max((maxX - minX) / 2, (maxY - minY) / 2) / 0.975;
  }
}

function CameraRig({ elevation, orientation }: { elevation: number; orientation: Color }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const side = orientation === "w" ? 1 : -1;
  const current = useRef(elevation);
  const tween = useRef<{ from: number; start: number } | null>(null);

  useLayoutEffect(() => {
    frameBoard(camera, current.current, side);
    invalidate();
  }, [camera, side, size, invalidate]);

  useEffect(() => {
    if (current.current === elevation) return;
    tween.current = { from: current.current, start: prefersReducedMotion() ? -Infinity : performance.now() };
    invalidate();
  }, [elevation, invalidate]);

  useFrame(() => {
    if (!tween.current) return;
    const t = Math.min(1, (performance.now() - tween.current.start) / CAMERA_MS);
    current.current = MathUtils.lerp(tween.current.from, elevation, easeInOut(t));
    frameBoard(camera, current.current, side);
    if (t < 1) invalidate();
    else tween.current = null;
  });
  return null;
}

/** Luz principal con sombra. Se coloca siempre a la izquierda de quien mira. */
function Lights({ side }: { side: 1 | -1 }) {
  const key = useRef<DirectionalLight>(null);
  useLayoutEffect(() => {
    const camera = key.current!.shadow.camera;
    camera.left = camera.bottom = -6.5;
    camera.right = camera.top = 6.5;
    camera.near = 1;
    camera.far = 26;
    camera.updateProjectionMatrix();
  }, []);
  return (
    <>
      <hemisphereLight args={["#ffffff", "#a08a70", 1.05]} />
      <directionalLight
        ref={key}
        castShadow
        position={[-5 * side, 11, 3.5 * side]}
        intensity={2.2}
        color="#fff6e8"
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={5}
      />
      <directionalLight position={[6 * side, 5, -7 * side]} intensity={0.9} color="#e4ecf5" />
    </>
  );
}

/** Punto del tablero sobre el que flota la pieza sostenida. */
type HoldPoint = RefObject<{ x: number; z: number }>;

interface PieceProps {
  piece: PieceState;
  side: 1 | -1;
  /** Presente mientras se sostiene esta pieza. */
  hold?: HoldPoint;
  captured?: boolean;
  onGone?: () => void;
}

function Piece({ piece, side, hold, captured, onGone }: PieceProps) {
  const group = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const [x, z] = squareToXZ(piece.square);
  const tween = useRef<{ x: number; y: number; z: number; start: number } | null>(null);
  const placed = useRef(false);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });

  // La posición la lleva la animación, no React: así no salta al cambiar de casilla.
  useLayoutEffect(() => {
    const at = group.current!.position;
    if (!placed.current) {
      at.set(x, 0, z);
      placed.current = true;
    } else if (hold) {
      tween.current = null;
    } else if (at.x !== x || at.y !== 0 || at.z !== z) {
      tween.current = { x: at.x, y: at.y, z: at.z, start: prefersReducedMotion() ? -Infinity : performance.now() };
    }
    invalidate();
  }, [x, z, hold, invalidate]);

  useEffect(() => {
    if (!captured) return;
    tween.current = { x, y: 0, z, start: prefersReducedMotion() ? -Infinity : performance.now() };
    invalidate();
  }, [captured, x, z, invalidate]);

  useFrame((_, delta) => {
    const from = tween.current;
    const node = group.current;
    if (!node) return;
    if (hold) {
      // Sigue al puntero con un poco de inercia. Tras un rato sin dibujar, delta es enorme.
      const target = new Vector3(hold.current.x, HOLD_HEIGHT, hold.current.z);
      node.position.lerp(target, prefersReducedMotion() ? 1 : 1 - Math.exp(-28 * Math.min(delta, 1 / 30)));
      if (node.position.distanceToSquared(target) > 1e-6) invalidate();
      return;
    }
    if (!from) return;
    const landing = from.y > 0 && Math.hypot(from.x - x, from.z - z) < 1;
    const t = Math.min(1, (performance.now() - from.start) / (captured ? CAPTURE_MS : landing ? LAND_MS : MOVE_MS));
    const eased = easeInOut(t);
    if (captured) {
      // La capturada se hunde en su casilla mientras llega la otra.
      node.scale.setScalar(Math.max(0.001, 1 - eased));
    } else {
      // Si se suelta en el aire ya viene elevada: solo baja.
      const lift = from.y > 0 ? 0 : piece.type === "n" ? 1.1 : 0.4;
      const height = from.y * (1 - eased ** 3) + Math.sin(Math.PI * eased) * lift;
      node.position.set(MathUtils.lerp(from.x, x, eased), t < 1 ? height : 0, MathUtils.lerp(from.z, z, eased));
    }
    if (t < 1) {
      invalidate();
      return;
    }
    tween.current = null;
    if (captured) gone.current?.();
  });

  // El caballo se ve de perfil, algo girado hacia el centro del tablero.
  const turn = (side === 1 ? 0 : Math.PI) + (piece.type === "n" ? -0.35 : 0);
  return (
    <group ref={group} userData={{ piece: piece.square }}>
      <mesh geometry={pieceGeometry(piece.type)} rotation-y={turn} castShadow receiveShadow>
        <meshStandardMaterial color={PIECE_COLOR[piece.color]} roughness={piece.color === "w" ? 0.55 : 0.42} />
      </mesh>
    </group>
  );
}

function Pieces({ fen, side, held, hold }: { fen: string; side: 1 | -1; held: string | null; hold: HoldPoint }) {
  const [state, setState] = useState(() => ({ fen, pieces: reconcile([], fen).pieces, captured: [] as PieceState[] }));
  let current = state;
  if (state.fen !== fen) {
    const next = reconcile(state.pieces, fen);
    current = { fen, pieces: next.pieces, captured: next.captured };
    setState(current);
  }
  const forget = (id: number) => setState((s) => ({ ...s, captured: s.captured.filter((p) => p.id !== id) }));
  return (
    <>
      {current.pieces.map((piece) => (
        <Piece key={piece.id} piece={piece} side={side} hold={piece.square === held ? hold : undefined} />
      ))}
      {current.captured.map((piece) => (
        <Piece key={piece.id} piece={piece} side={side} captured onGone={() => forget(piece.id)} />
      ))}
    </>
  );
}

function SquareMark({ square, color, opacity }: { square: string; color: string; opacity: number }) {
  const [x, z] = squareToXZ(square);
  return (
    <mesh position={[x, 0.004, z]} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
}

/** Destino posible: punto en casilla vacía, aro alrededor de una pieza que se puede capturar. */
function TargetMark({ square, capture }: { square: string; capture: boolean }) {
  const [x, z] = squareToXZ(square);
  return (
    <mesh position={[x, 0.008, z]} rotation-x={-Math.PI / 2}>
      <ringGeometry args={capture ? [0.4, 0.47, 40] : [0, 0.14, 28]} />
      <meshBasicMaterial color="#1c120b" transparent opacity={0.5} depthWrite={false} />
    </mesh>
  );
}

function BoardBody({ orientation }: { orientation: Color }) {
  const invalidate = useThree((s) => s.invalidate);
  const texture = useMemo(
    () => createBoardTexture(orientation, getComputedStyle(document.body).fontFamily),
    [orientation],
  );
  useEffect(() => {
    invalidate();
    return () => texture.dispose();
  }, [texture, invalidate]);
  return (
    <>
      <mesh position-y={-THICKNESS / 2 - 0.001} castShadow>
        <boxGeometry args={[BOARD_SIZE, THICKNESS, BOARD_SIZE]} />
        <meshStandardMaterial color={WOOD.frame} roughness={0.7} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[BOARD_SIZE, BOARD_SIZE]} />
        <meshStandardMaterial map={texture} roughness={0.72} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-THICKNESS} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial opacity={0.16} />
      </mesh>
    </>
  );
}

export default function Board3D({ fen, lastMove, check, targets, orientation = "w", onMove, label, high }: BoardProps & { high?: boolean }) {
  const { selected, options, press, drop } = useSelection(fen, targets, onMove);
  const [holding, setHolding] = useState(false);
  const [over, setOver] = useState<string>();
  const hold = useRef({ x: 0, z: 0 });
  const letGo = useRef<(() => void) | null>(null);
  // Si la posición cambia mientras se sostiene, se deselecciona y la pieza vuelve sola.
  const held = holding ? selected : null;
  const latestDrop = useRef(drop);
  useEffect(() => {
    latestDrop.current = drop;
  });
  useEffect(() => () => letGo.current?.(), []);
  const side = orientation === "w" ? 1 : -1;
  const occupied = useMemo(() => new Set(reconcile([], fen).pieces.map((p) => p.square)), [fen]);

  /** Sigue al puntero, aunque salga del lienzo, hasta que se suelta la pieza de `from`. */
  const follow = (event: ThreeEvent<PointerEvent>, from: string) => {
    const { camera, pointerId } = event;
    const canvas = event.nativeEvent.target as HTMLCanvasElement;
    const reach = targets?.get(from) ?? [];
    const [homeX, homeZ] = squareToXZ(from);
    const ray = new Raycaster();
    const ground = new Vector3();

    /** Punto del tablero bajo el puntero. */
    const aim = ({ clientX, clientY }: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera);
      ray.ray.intersectPlane(GROUND, ground);
      return { x: ground.x, z: ground.z };
    };
    const legal = (x: number, z: number) => {
      const square = xzToSquare(x, z);
      return square && reach.includes(square) ? square : undefined;
    };

    // La pieza queda pegada al punto por el que se cogió y cae donde flota. Si ahí
    // no puede, vale la casilla que señala el puntero.
    const start = aim(event.nativeEvent);
    let moved = false;
    let aimed: string | undefined;
    hold.current = { x: homeX, z: homeZ };

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      // Un toque con pulso no es un arrastre.
      moved ||= Math.hypot(e.clientX - event.nativeEvent.clientX, e.clientY - event.nativeEvent.clientY) > 5;
      if (!moved) return;
      const at = aim(e);
      let x = homeX + at.x - start.x;
      let z = homeZ + at.z - start.z;
      aimed = xzToSquare(x, z) === from ? undefined : (legal(x, z) ?? legal(at.x, at.z));
      if (aimed) {
        const [cx, cz] = squareToXZ(aimed);
        x = MathUtils.clamp(x, cx - 0.4, cx + 0.4);
        z = MathUtils.clamp(z, cz - 0.4, cz + 0.4);
      }
      const edge = BOARD_SIZE / 2;
      hold.current = { x: MathUtils.clamp(x, -edge, edge), z: MathUtils.clamp(z, -edge, edge) };
      setOver(aimed);
      invalidate();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      move(e);
      letGo.current?.();
      setHolding(false);
      setOver(undefined);
      if (e.type === "pointerup") latestDrop.current(aimed);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    letGo.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      letGo.current = null;
    };
    setHolding(true);
  };

  const pressAt = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    if (letGo.current || event.button !== 0) return; // ya hay una en la mano
    // Se toca la pieza o su casilla: en ambos casos cuenta la casilla de la pieza.
    const square: string | undefined = event.object.parent?.userData.piece ?? xzToSquare(event.point.x, event.point.z);
    if (press(square) && square) follow(event, square);
  };

  return (
    <Canvas
      className="board-canvas"
      style={{ touchAction: onMove ? "none" : "pan-y", cursor: held ? "grabbing" : onMove ? "grab" : "default" }}
      role="img"
      aria-label={label}
      frameloop="demand"
      dpr={[1, 2]}
      shadows="percentage"
      flat
      camera={{ fov: 28, near: 1, far: 80 }}
      gl={{ antialias: true, alpha: true }}
    >
      <CameraRig elevation={MathUtils.degToRad(high ? 74 : 54)} orientation={orientation} />
      <Lights side={side} />
      <group onPointerDown={onMove ? pressAt : undefined}>
        <BoardBody orientation={orientation} />
        <Pieces fen={fen} side={side} held={held} hold={hold} />
      </group>
      {lastMove && <SquareMark square={lastMove.from} color={MARK.last} opacity={0.3} />}
      {lastMove && <SquareMark square={lastMove.to} color={MARK.last} opacity={0.45} />}
      {check && <SquareMark square={check} color={MARK.check} opacity={0.6} />}
      {selected && <SquareMark square={selected} color={MARK.selected} opacity={0.6} />}
      {held && over && <SquareMark square={over} color={MARK.selected} opacity={0.6} />}
      {options.map((square) => (
        <TargetMark key={square} square={square} capture={occupied.has(square)} />
      ))}
    </Canvas>
  );
}
