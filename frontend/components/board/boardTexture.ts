import { CanvasTexture, SRGBColorSpace } from "three";
import type { Color } from "@/lib/position";

/** Ancho del marco, en casillas. */
export const FRAME = 0.42;
export const BOARD_SIZE = 8 + FRAME * 2;

export const WOOD = {
  light: "#dcbd8c",
  dark: "#8d5f3f",
  frame: "#4a3022",
  label: "#d8bd93",
};

/** Aleatorio reproducible: la veta es la misma en cada carga. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Tablero completo (marco, casillas, veta y coordenadas) en una sola textura. */
export function createBoardTexture(orientation: Color, fontFamily: string): CanvasTexture {
  const size = 2048;
  const unit = size / BOARD_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const random = seeded(64);

  const plank = (x: number, y: number, w: number, h: number, color: string, vertical: boolean) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    // Cada tablilla tiene su propio tono y unas pocas vetas suaves.
    ctx.fillStyle = random() > 0.5 ? "#fff" : "#000";
    ctx.globalAlpha = random() * 0.05;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#2b1609";
    const length = vertical ? h : w;
    const across = vertical ? w : h;
    for (let i = 0; i < across / 14; i++) {
      const at = random() * across;
      const bend = (random() - 0.5) * 26;
      ctx.globalAlpha = 0.03 + random() * 0.07;
      ctx.lineWidth = 0.8 + random() * 2.2;
      ctx.beginPath();
      if (vertical) {
        ctx.moveTo(x + at, y);
        ctx.quadraticCurveTo(x + at + bend, y + length / 2, x + at, y + length);
      } else {
        ctx.moveTo(x, y + at);
        ctx.quadraticCurveTo(x + length / 2, y + at + bend, x + length, y + at);
      }
      ctx.stroke();
    }
    ctx.restore();
  };

  plank(0, 0, size, size, WOOD.frame, false);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const isLight = (row + col) % 2 === 0;
      plank((FRAME + col) * unit, (FRAME + row) * unit, unit, unit, isLight ? WOOD.light : WOOD.dark, true);
    }
  }

  ctx.fillStyle = WOOD.label;
  ctx.font = `600 ${unit * 0.24}px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = (text: string, x: number, y: number) => {
    ctx.save();
    ctx.translate(x * unit, y * unit);
    if (orientation === "b") ctx.rotate(Math.PI);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  // Solo en los dos lados que quedan delante y a la izquierda de quien mira.
  const near = orientation === "w" ? BOARD_SIZE - FRAME / 2 : FRAME / 2;
  const left = orientation === "w" ? FRAME / 2 : BOARD_SIZE - FRAME / 2;
  for (let i = 0; i < 8; i++) {
    label("abcdefgh"[i], FRAME + i + 0.5, near);
    label(String(8 - i), left, FRAME + i + 0.5);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
