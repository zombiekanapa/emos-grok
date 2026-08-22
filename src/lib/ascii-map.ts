import type { Coord } from "./geo";
import type { Site } from "./data";

export const MAP_BOUNDS = {
  north: 53.475,
  south: 53.372,
  west: 14.505,
  east: 14.695,
};

export type Cell = {
  ch: string;
  id?: string;
  dim: boolean;
};

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

export function project(
  c: Coord,
  cols: number,
  rows: number,
): { x: number; y: number; off: boolean } {
  const { north, south, west, east } = MAP_BOUNDS;
  const nx = (c.lng - west) / (east - west);
  const ny = (north - c.lat) / (north - south);
  const off = nx < 0 || nx > 1 || ny < 0 || ny > 1;
  const x = clamp(Math.round(nx * (cols - 1)), 0, cols - 1);
  const y = clamp(Math.round(ny * (rows - 1)), 0, rows - 1);
  return { x, y, off };
}

function stampLabel(grid: Cell[][], x: number, y: number, text: string) {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  if (y < 0 || y >= rows) return;
  for (let i = 0; i < text.length; i++) {
    const cx = x + i;
    if (cx < 0 || cx >= cols) continue;
    const cell = grid[y][cx];
    if (cell.id) continue;
    grid[y][cx] = { ch: text[i] ?? " ", dim: true };
  }
}

function plotLine(
  grid: Cell[][],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ch: string,
) {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  let dx = Math.abs(x1 - x0);
  let dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  while (true) {
    if (x >= 0 && x < cols && y >= 0 && y < rows && !grid[y][x].id) {
      grid[y][x] = { ch, dim: true };
    }
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

const RIVER: Coord[] = [
  { lat: 53.474, lng: 14.575 },
  { lat: 53.46, lng: 14.582 },
  { lat: 53.445, lng: 14.578 },
  { lat: 53.432, lng: 14.57 },
  { lat: 53.426, lng: 14.566 },
  { lat: 53.418, lng: 14.572 },
  { lat: 53.408, lng: 14.585 },
  { lat: 53.4, lng: 14.6 },
  { lat: 53.39, lng: 14.62 },
  { lat: 53.374, lng: 14.64 },
];

export function buildMap(opts: {
  cols: number;
  rows: number;
  sites: Site[];
  selectedId: string | null;
  you: Coord | null;
}): Cell[][] {
  const { cols, rows, sites, selectedId, you } = opts;
  const grid: Cell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ ch: ".", dim: true })),
  );

  for (let i = 0; i < RIVER.length - 1; i++) {
    const a = project(RIVER[i], cols, rows);
    const b = project(RIVER[i + 1], cols, rows);
    plotLine(grid, a.x, a.y, b.x, b.y, "~");
  }

  const labels: { c: Coord; t: string }[] = [
    { c: { lat: 53.458, lng: 14.52 }, t: "NIEBUSZEWO" },
    { c: { lat: 53.432, lng: 14.515 }, t: "DOWNTOWN" },
    { c: { lat: 53.422, lng: 14.515 }, t: "TURZYN" },
    { c: { lat: 53.405, lng: 14.515 }, t: "POMORZANY" },
    { c: { lat: 53.392, lng: 14.64 }, t: "EAST BANK" },
    { c: { lat: 53.428, lng: 14.578 }, t: "ODER" },
  ];
  for (const lb of labels) {
    const p = project(lb.c, cols, rows);
    stampLabel(grid, p.x, p.y, lb.t);
  }

  const occupancy = new Map<string, Site>();
  for (const site of sites) {
    const p = project(site, cols, rows);
    const key = `${p.x},${p.y}`;
    const prev = occupancy.get(key);
    const rank = (s: Site) =>
      s.id === selectedId
        ? 5
        : s.layer === "shelter"
          ? 4
          : s.layer === "hospital"
            ? 3
            : s.layer === "water"
              ? 2
              : s.layer === "bridge"
                ? 1
                : 0;
    if (!prev || rank(site) >= rank(prev)) occupancy.set(key, site);
  }

  for (const [key, site] of occupancy) {
    const [xs, ys] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    const selected = site.id === selectedId;
    grid[y][x] = {
      ch: selected ? "#" : site.glyph,
      id: site.id,
      dim: false,
    };
  }

  if (you) {
    const p = project(you, cols, rows);
    grid[p.y][p.x] = { ch: "@", dim: false, id: grid[p.y][p.x].id };
  }

  if (rows >= 3 && cols >= 3) {
    for (let x = 0; x < cols; x++) {
      const edge = x === 0 || x === cols - 1 ? "+" : "-";
      if (!grid[0][x].id) grid[0][x] = { ch: edge, dim: true };
      if (!grid[rows - 1][x].id) grid[rows - 1][x] = { ch: edge, dim: true };
    }
    for (let y = 1; y < rows - 1; y++) {
      if (!grid[y][0].id) grid[y][0] = { ch: "|", dim: true };
      if (!grid[y][cols - 1].id) grid[y][cols - 1] = { ch: "|", dim: true };
    }
  }

  return grid;
}
