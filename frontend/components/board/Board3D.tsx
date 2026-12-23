"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MathUtils, PerspectiveCamera, Vector3, type DirectionalLight, type Group } from "three";
import { reconcile, squareToXZ, xzToSquare, type Color, type PieceState } from "@/lib/position";
import { BOARD_SIZE, createBoardTexture, WOOD } from "./boardTexture";
import { pieceGeometry } from "./pieces";
import type { BoardProps } from "./types";
import { useSelection } from "./useSelection";

const MOVE_MS = 260;
const CAPTURE_MS = 200;
const CAMERA_MS = 350;
const THICKNESS = 0.3;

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

function Piece({ piece, side, captured, onGone }: { piece: PieceState; side: 1 | -1; captured?: boolean; onGone?: () => void }) {
  const group = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const [x, z] = squareToXZ(piece.square);
  const tween = useRef<{ x: number; z: number; start: number } | null>(null);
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
    } else if (at.x !== x || at.z !== z) {
      tween.current = { x: at.x, z: at.z, start: prefersReducedMotion() ? -Infinity : performance.now() };
    }
    invalidate();
  }, [x, z, invalidate]);

  useEffect(() => {
    if (!captured) return;
    tween.current = { x, z, start: prefersReducedMotion() ? -Infinity : performance.now() };
    invalidate();
  }, [captured, x, z, invalidate]);

  useFrame(() => {
    const from = tween.current;
    const node = group.current;
    if (!from || !node) return;
    const t = Math.min(1, (performance.now() - from.start) / (captured ? CAPTURE_MS : MOVE_MS));
    const eased = easeInOut(t);
    if (captured) {
      // La capturada se hunde en su casilla mientras llega la otra.
      node.scale.setScalar(Math.max(0.001, 1 - eased));
    } else {
      const lift = piece.type === "n" ? 1.1 : 0.4;
      node.position.set(MathUtils.lerp(from.x, x, eased), Math.sin(Math.PI * eased) * lift, MathUtils.lerp(from.z, z, eased));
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
    <group ref={group} userData={{ piece: true }}>
      <mesh geometry={pieceGeometry(piece.type)} rotation-y={turn} castShadow receiveShadow>
        <meshStandardMaterial color={PIECE_COLOR[piece.color]} roughness={piece.color === "w" ? 0.55 : 0.42} />
      </mesh>
    </group>
  );
}

function Pieces({ fen, side }: { fen: string; side: 1 | -1 }) {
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
        <Piece key={piece.id} piece={piece} side={side} />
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
  const { selected, options, press, release } = useSelection(fen, targets, onMove);
  const side = orientation === "w" ? 1 : -1;
  const occupied = useMemo(() => new Set(reconcile([], fen).pieces.map((p) => p.square)), [fen]);

  // Se toca la pieza o su casilla: en ambos casos cuenta la casilla de la pieza.
  const squareOf = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const parent = event.object.parent;
    const at = parent?.userData.piece ? parent.position : event.point;
    return xzToSquare(at.x, at.z);
  };

  return (
    <Canvas
      className="board-canvas"
      style={{ touchAction: onMove ? "none" : "pan-y", cursor: onMove ? "pointer" : "default" }}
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
      <group
        onPointerDown={onMove ? (e: ThreeEvent<PointerEvent>) => press(squareOf(e)) : undefined}
        onPointerUp={onMove ? (e: ThreeEvent<PointerEvent>) => release(squareOf(e)) : undefined}
      >
        <BoardBody orientation={orientation} />
        <Pieces fen={fen} side={side} />
      </group>
      {lastMove && <SquareMark square={lastMove.from} color={MARK.last} opacity={0.3} />}
      {lastMove && <SquareMark square={lastMove.to} color={MARK.last} opacity={0.45} />}
      {check && <SquareMark square={check} color={MARK.check} opacity={0.6} />}
      {selected && <SquareMark square={selected} color={MARK.selected} opacity={0.6} />}
      {options.map((square) => (
        <TargetMark key={square} square={square} capture={occupied.has(square)} />
      ))}
    </Canvas>
  );
}
