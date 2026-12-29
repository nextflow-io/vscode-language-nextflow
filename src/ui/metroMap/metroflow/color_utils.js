// Colors are computed by metroflow.
//  - Edges get one color per distinct condition (a "metro line"), with no limit on the number of colors.
//  - Subworkflows get a light background whose lightness decreases with their depth,
//    so a nested subworkflow is always darker than the ones containing it.

import * as d3 from 'd3';

const GOLDEN_ANGLE = 137.508;

// Each variant gives a few hand-picked colors used first, then colors are generated
// indefinitely in HCL space (perceptually uniform) following the golden angle.
//   generated: { hue: starting hue, c: chroma, l: lightness } for generated line colors
//   onDark: what replaces these on a dark background, where dark colors are hard to see (optional)
//   subworkflow: { lTop, lBottom: lightness range from top level to deepest level,
//                  maxStep: max lightness drop between two levels,
//                  c, cStep: chroma at top level and its increase per level }
export const COLOR_VARIANTS = {
    nfcore: {
        label: "nf-core",
        // Default theme of nf-metro, which draws the metro maps of nf-core pipelines
        // https://github.com/seqeralabs/nf-metro/blob/main/src/nf_metro/themes/default.yaml
        base: ["#2DB572", "#0570B0", "#F5C542", "#E63946", "#9B59B6", "#FF9800", "#00BCD4", "#795548"],
        onDark: { base: ["#2DB572", "#0579BF", "#F5C542", "#E63946", "#9B59B6", "#FF9800", "#00BCD4", "#966959"] },
        generated: { hue: 165, c: 40, l: 55 },
        subworkflow: { lTop: 98, lBottom: 82, maxStep: 5, c: 8, cStep: 4 },
    },
    tableau: {
        label: "Tableau",
        base: ["#4E79A7", "#E15759", "#EDC948", "#FF9DA7", "#F28E2B", "#76B7B2", "#B07AA1", "#59A14F", "#9C755F"],
        generated: { hue: 20, c: 50, l: 62 },
        subworkflow: { lTop: 98, lBottom: 82, maxStep: 5, c: 8, cStep: 4 },
    },
    vivid: {
        label: "Vivid",
        base: ["#E6194B", "#3CB44B", "#4363D8", "#F58231", "#911EB4", "#42D4F4", "#F032E6", "#BFEF45", "#469990"],
        generated: { hue: 40, c: 75, l: 55 },
        subworkflow: { lTop: 97, lBottom: 78, maxStep: 6, c: 12, cStep: 6 },
    },
    pastel: {
        label: "Pastel",
        base: ["#8DD3C7", "#BEBADA", "#FB8072", "#80B1D3", "#FDB462", "#B3DE69", "#FCCDE5", "#BC80BD", "#CCEBC5"],
        generated: { hue: 60, c: 35, l: 78 },
        subworkflow: { lTop: 99, lBottom: 86, maxStep: 4, c: 6, cStep: 3 },
    },
    dark: {
        label: "Dark",
        base: ["#1B4F72", "#922B21", "#7D6608", "#145A32", "#6C3483", "#A04000", "#0E6655", "#4D5656"],
        generated: { hue: 0, c: 45, l: 35 },
        // the same hues, lighter
        onDark: {
            base: ["#48769B", "#BB5040", "#887016", "#3E8055", "#975BAE", "#BB571A", "#307F6D", "#6C7676"],
            generated: { hue: 0, c: 45, l: 62 },
        },
        subworkflow: { lTop: 96, lBottom: 74, maxStep: 7, c: 6, cStep: 4 },
    },
    colorblind: {
        label: "Colorblind safe",
        // Okabe-Ito palette
        base: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#CC79A7", "#56B4E9", "#F0E442", "#000000"],
        generated: { hue: 250, c: 55, l: 55 },
        // light grey instead of black
        onDark: { base: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#CC79A7", "#56B4E9", "#F0E442", "#CCCCCC"] },
        subworkflow: { lTop: 98, lBottom: 82, maxStep: 5, c: 8, cStep: 4 },
    },
};

export const DEFAULT_COLOR_VARIANT = "tableau";

export const CUSTOM_PALETTE = "custom";

// Builds a variant from a list of colors chosen by the user. Once these colors are used,
// new ones are generated starting from the hue of the first custom color.
export function makeCustomVariant(colors) {
    const base = (colors || []).filter(c => d3.color(c));
    const firstHue = base.length ? d3.hcl(base[0]).h : NaN;
    return {
        label: "Custom",
        base,
        generated: { hue: Number.isNaN(firstHue) ? 0 : firstHue + 30, c: 50, l: 60 },
        subworkflow: COLOR_VARIANTS[DEFAULT_COLOR_VARIANT].subworkflow,
    };
}

// Accepts either a variant name or a variant object (e.g. from makeCustomVariant)
function getVariant(variant) {
    if (variant && typeof variant === "object") return variant;
    return COLOR_VARIANTS[variant] || COLOR_VARIANTS[DEFAULT_COLOR_VARIANT];
}

// Returns the index-th color of the variant. Never runs out of colors: past the base
// palette, hues follow the golden angle and lightness alternates between rounds so that
// colors with close hues remain distinguishable.
export function getColor(index, variant) {
    const v = getVariant(variant);
    if (index < v.base.length) return v.base[index];

    const i = index - v.base.length;
    const { hue, c, l } = v.generated;
    const round = Math.floor((i * GOLDEN_ANGLE) / 360);
    const lightnessShift = [0, -12, 10, -6, 6][round % 5];
    const h = (hue + i * GOLDEN_ANGLE) % 360;
    return d3.hcl(h, c, Math.max(15, Math.min(90, l + lightnessShift))).formatHex();
}

// Background color of a subworkflow: hue from the variant, lightness from the depth.
// depth is 0 for top level subworkflows, maxDepth is the depth of the deepest one.
export function getSubworkflowColor(index, depth, maxDepth, variant) {
    const v = getVariant(variant);
    const { lTop, lBottom, maxStep, c, cStep } = v.subworkflow;

    let h = d3.hcl(getColor(index, variant)).h;
    if (Number.isNaN(h)) h = (v.generated.hue + index * GOLDEN_ANGLE) % 360;

    const step = maxDepth > 0 ? Math.min(maxStep, (lTop - lBottom) / maxDepth) : 0;
    return d3.hcl(h, c + cStep * depth, lTop - step * depth).formatHex();
}

// Grey backgrounds for subworkflows: light at the top level, a bit darker at each level,
// never darker than lBottom
export const GREY_SUBWORKFLOWS = { lTop: 97, lBottom: 86, maxStep: 4 };

export function getGreySubworkflowColor(depth, maxDepth) {
    const { lTop, lBottom, maxStep } = GREY_SUBWORKFLOWS;
    const step = maxDepth > 0 ? Math.min(maxStep, (lTop - lBottom) / maxDepth) : 0;
    return d3.hcl(0, 0, lTop - step * depth).formatHex();
}

function subworkflowDepth(id) {
    return id.split(".").length - 1;
}

// Whether a color is dark, e.g. to draw on it with light colors
export function isDark(color) {
    return d3.hcl(color).l < 50;
}

// The colors of a variant (see getVariant) for a map drawn on a background
export function getVariantOn(background, variant) {
    const v = getVariant(variant);
    return isDark(background) ? { ...v, ...v.onDark } : v;
}

// Subworkflow backgrounds are light shades, getting darker with depth. On a dark background,
// the same shade is mirrored: dark, getting lighter with depth, just above the background.
function fitToBackground(color, background) {
    if (!isDark(background)) return color;
    const { h, c, l } = d3.hcl(color);
    return d3.hcl(h, c, d3.hcl(background).l + (100 - l)).formatHex();
}

// Sets the colors of the subworkflows, and returns the function that gives the color of a condition.
// greySubworkflows: subworkflows are shades of grey instead of using the palette's hues
// background: the color the map is drawn on
export function applyColors(data, variant, greySubworkflows = false, background = "#fff") {
    variant = getVariantOn(background, variant);

    // Lines without a condition have the first color, then the main conditions the next ones
    const conditionIndex = new Map([undefined, ...data.conditions].map((condition, index) => [condition, index]));

    const ids = Object.keys(data.subworkflows);
    const maxDepth = ids.length ? Math.max(...ids.map(subworkflowDepth)) : 0;
    ids.forEach((id, index) => {
        const depth = subworkflowDepth(id);
        data.subworkflows[id].color = fitToBackground(greySubworkflows
            ? getGreySubworkflowColor(depth, maxDepth)
            : getSubworkflowColor(index, depth, maxDepth, variant), background);
    });

    return condition => getColor(conditionIndex.get(condition), variant);
}
