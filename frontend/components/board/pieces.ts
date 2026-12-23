import {
  BoxGeometry,
  BufferGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Path,
  Shape,
  SphereGeometry,
} from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import type { PieceType } from "@/lib/position";

/*
 * Piezas Staunton simplificadas, generadas por código: perfiles torneados más
 * algún detalle (almenas, corona, cruz). Una casilla mide 1; la base está en y=0.
 */

const SEGMENTS = 40;
/** Por debajo de este ángulo la superficie se ve curva; por encima, con arista. */
const CREASE = 0.7;

function turned(draw: (path: Path) => void): BufferGeometry {
  const path = new Path();
  path.moveTo(0, 0);
  draw(path);
  return new LatheGeometry(path.getPoints(10), SEGMENTS);
}

/** Pie común a todas las piezas. */
function foot(path: Path, radius: number) {
  path.lineTo(radius, 0);
  path.lineTo(radius, 0.07);
  path.quadraticCurveTo(radius, 0.13, radius - 0.06, 0.15);
  path.lineTo(radius - 0.07, 0.19);
}

function collar(path: Path, y: number, radius: number, neck: number) {
  path.lineTo(radius, y + 0.02);
  path.lineTo(radius, y + 0.06);
  path.lineTo(neck, y + 0.09);
}

function ball(radius: number, y: number, x = 0, z = 0): BufferGeometry {
  return new SphereGeometry(radius, 24, 16).translate(x, y, z);
}

function ring(count: number, make: (angle: number) => BufferGeometry): BufferGeometry[] {
  return Array.from({ length: count }, (_, i) => make((i / count) * Math.PI * 2));
}

function build(parts: BufferGeometry[]): BufferGeometry {
  const flat = parts.map((part) => {
    const geometry = part.index ? part.toNonIndexed() : part;
    geometry.deleteAttribute("uv");
    return geometry;
  });
  return toCreasedNormals(mergeGeometries(flat), CREASE);
}

function pawn() {
  return build([
    turned((p) => {
      foot(p, 0.3);
      p.quadraticCurveTo(0.11, 0.26, 0.1, 0.5);
      collar(p, 0.5, 0.17, 0.08);
      p.lineTo(0, 0.6);
    }),
    ball(0.165, 0.71),
  ]);
}

function rook() {
  return build([
    turned((p) => {
      foot(p, 0.34);
      p.quadraticCurveTo(0.2, 0.3, 0.19, 0.62);
      p.lineTo(0.27, 0.68);
      p.lineTo(0.27, 0.82);
      p.lineTo(0.18, 0.82);
      p.lineTo(0.18, 0.76);
      p.lineTo(0, 0.76);
    }),
    ...ring(6, (angle) => new BoxGeometry(0.15, 0.1, 0.09).translate(0, 0.86, 0.225).rotateY(angle)),
  ]);
}

function knight() {
  const head = new Shape();
  head.moveTo(0.24, 0);
  head.bezierCurveTo(0.33, 0.34, 0.24, 0.66, 0.05, 0.76);
  head.lineTo(0.03, 0.87);
  head.lineTo(-0.06, 0.76);
  head.quadraticCurveTo(-0.15, 0.71, -0.19, 0.6);
  head.lineTo(-0.35, 0.42);
  head.quadraticCurveTo(-0.38, 0.33, -0.3, 0.29);
  head.lineTo(-0.22, 0.31);
  head.quadraticCurveTo(-0.12, 0.38, -0.05, 0.37);
  head.quadraticCurveTo(-0.06, 0.24, -0.18, 0.14);
  head.quadraticCurveTo(-0.23, 0.08, -0.22, 0);
  const depth = 0.15;
  return build([
    turned((p) => {
      foot(p, 0.34);
      p.lineTo(0.25, 0.21);
      p.lineTo(0, 0.21);
    }),
    new ExtrudeGeometry(head, { depth, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.035, bevelSegments: 4, curveSegments: 14 })
      .translate(0, 0, -depth / 2)
      .translate(0, 0.2, 0),
  ]);
}

function bishop() {
  return build([
    turned((p) => {
      foot(p, 0.33);
      p.quadraticCurveTo(0.12, 0.3, 0.1, 0.68);
      collar(p, 0.68, 0.19, 0.1);
      p.quadraticCurveTo(0.2, 0.86, 0.15, 0.97);
      p.quadraticCurveTo(0.1, 1.07, 0.03, 1.13);
      p.lineTo(0, 1.13);
    }),
    ball(0.05, 1.16),
  ]);
}

function queen() {
  return build([
    turned((p) => {
      foot(p, 0.37);
      p.quadraticCurveTo(0.14, 0.34, 0.11, 0.86);
      collar(p, 0.86, 0.21, 0.12);
      p.quadraticCurveTo(0.14, 1.1, 0.24, 1.2);
      p.lineTo(0.17, 1.2);
      p.quadraticCurveTo(0.1, 1.27, 0, 1.28);
    }),
    ...ring(8, (angle) => ball(0.042, 1.22, Math.sin(angle) * 0.21, Math.cos(angle) * 0.21)),
    ball(0.06, 1.31),
  ]);
}

function king() {
  return build([
    turned((p) => {
      foot(p, 0.37);
      p.quadraticCurveTo(0.16, 0.34, 0.13, 0.92);
      collar(p, 0.92, 0.23, 0.14);
      p.quadraticCurveTo(0.15, 1.14, 0.22, 1.24);
      p.quadraticCurveTo(0.12, 1.32, 0, 1.33);
    }),
    new BoxGeometry(0.065, 0.24, 0.065).translate(0, 1.43, 0),
    new BoxGeometry(0.19, 0.065, 0.065).translate(0, 1.45, 0),
  ]);
}

const BUILDERS: Record<PieceType, () => BufferGeometry> = { p: pawn, r: rook, n: knight, b: bishop, q: queen, k: king };
const cache = new Map<PieceType, BufferGeometry>();

/** Geometría compartida por todas las piezas del mismo tipo. */
export function pieceGeometry(type: PieceType): BufferGeometry {
  let geometry = cache.get(type);
  if (!geometry) {
    geometry = BUILDERS[type]();
    cache.set(type, geometry);
  }
  return geometry;
}
