// Colors of the lines and subworkflows.
//  - Each main route has a color of the palette, and the other lines are grey.
//  - Subworkflows get a light grey background whose lightness decreases with their depth,
//    so a nested subworkflow is always darker than the ones containing it.

import * as d3 from "d3";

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

// The lines that are not on a main route
const OTHER = "#bdbdbd";
const OTHER_ON_DARK = "#5c5c5c";

/** How many routes can have a color. */
export const MAX_ROUTES = PALETTE.length;

// Backgrounds of the subworkflows: light at the top level, a bit darker at each level (by at
// most maxStep), never darker than lBottom
const SUBWORKFLOWS = { lTop: 97, lBottom: 86, maxStep: 4 };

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

/** The color of a line, by the index of the color of its route if any. */
export function getLineColor(
  route: number | undefined,
  background: string
): string {
  const dark = isDark(background);
  if (route === undefined) return dark ? OTHER_ON_DARK : OTHER;
  return (dark ? PALETTE_ON_DARK : PALETTE)[route];
}

/** The background of each subworkflow, by its path. */
export function getSubworkflowColors(
  paths: string[],
  background: string
): Map<string, string> {
  const maxDepth = Math.max(0, ...paths.map(subworkflowDepth));
  return new Map(
    paths.map((path) => [
      path,
      fitToBackground(
        getSubworkflowColor(subworkflowDepth(path), maxDepth),
        background
      )
    ])
  );
}
