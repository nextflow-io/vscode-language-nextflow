// Colors of the lines and subworkflows.
//  - Edges get one color per distinct condition (a "metro line"), with no limit on the number of colors.
//  - Subworkflows get a light grey background whose lightness decreases with their depth,
//    so a nested subworkflow is always darker than the ones containing it.

import * as d3 from "d3";
import type { MetroMap } from "../metroMap";

const GOLDEN_ANGLE = 137.508;

// Default theme of nf-metro, which draws the metro maps of nf-core pipelines
// https://github.com/seqeralabs/nf-metro/blob/main/src/nf_metro/themes/default.yaml
const PALETTE = [
  "#2DB572",
  "#0570B0",
  "#F5C542",
  "#E63946",
  "#9B59B6",
  "#FF9800",
  "#00BCD4",
  "#795548"
];
// The dark colors are lighter on a dark background
const PALETTE_ON_DARK = [
  "#2DB572",
  "#0579BF",
  "#F5C542",
  "#E63946",
  "#9B59B6",
  "#FF9800",
  "#00BCD4",
  "#966959"
];

// The colors after those of the palette: starting hue, chroma and lightness
const GENERATED = { hue: 165, c: 40, l: 55 };

// Backgrounds of the subworkflows: light at the top level, a bit darker at each level (by at
// most maxStep), never darker than lBottom
const SUBWORKFLOWS = { lTop: 97, lBottom: 86, maxStep: 4 };

// Returns the index-th color. Never runs out of colors: past the palette, colors are generated
// in HCL space (perceptually uniform), hues follow the golden angle and lightness alternates
// between rounds so that colors with close hues remain distinguishable.
function getColor(index: number, palette: string[]): string {
  if (index < palette.length) return palette[index];

  const i = index - palette.length;
  const { hue, c, l } = GENERATED;
  const round = Math.floor((i * GOLDEN_ANGLE) / 360);
  const lightnessShift = [0, -12, 10, -6, 6][round % 5];
  const h = (hue + i * GOLDEN_ANGLE) % 360;
  return d3.hcl(h, c, l + lightnessShift).formatHex();
}

function getSubworkflowColor(depth: number, maxDepth: number): string {
  const { lTop, lBottom, maxStep } = SUBWORKFLOWS;
  const step =
    maxDepth > 0 ? Math.min(maxStep, (lTop - lBottom) / maxDepth) : 0;
  return d3.hcl(0, 0, lTop - step * depth).formatHex();
}

function subworkflowDepth(id: string): number {
  return id.split(".").length - 1;
}

// Whether a color is dark, e.g. to draw on it with light colors
export function isDark(color: string): boolean {
  return d3.hcl(color).l < 50;
}

// A color that stands out from the given one, for borders and titles. Dark shades are near
// black, so they need twice the change to stand out as much.
export function contrasted(
  color: string,
  k: number,
  background: string
): string {
  const c = d3.color(color)!;
  return (isDark(background) ? c.brighter(2 * k) : c.darker(k)).toString();
}

// Subworkflow backgrounds are light shades, getting darker with depth. On a dark background,
// the same shade is mirrored: dark, getting lighter with depth, just above the background.
function fitToBackground(color: string, background: string): string {
  if (!isDark(background)) return color;
  const { h, c, l } = d3.hcl(color);
  return d3.hcl(h, c, d3.hcl(background).l + (100 - l)).formatHex();
}

export interface MapColors {
  /** The color of the lines that have a condition, or none. */
  ofCondition: (condition: string | undefined) => string;
  /** The background of each subworkflow, by its path. */
  subworkflows: Map<string, string>;
}

// Chooses the colors of a map. background: the color the map is drawn on
export function chooseColors(data: MetroMap, background: string): MapColors {
  const palette = isDark(background) ? PALETTE_ON_DARK : PALETTE;

  // Lines without a condition have the first color, then the main conditions the next ones
  const conditionIndex = new Map<string | undefined, number>(
    [undefined, ...data.conditions].map((condition, index) => [
      condition,
      index
    ])
  );

  const ids = Object.keys(data.subworkflows);
  const maxDepth = ids.length ? Math.max(...ids.map(subworkflowDepth)) : 0;
  const subworkflows = new Map(
    ids.map((id) => [
      id,
      fitToBackground(
        getSubworkflowColor(subworkflowDepth(id), maxDepth),
        background
      )
    ])
  );

  return {
    ofCondition: (condition) =>
      getColor(conditionIndex.get(condition)!, palette),
    subworkflows
  };
}
