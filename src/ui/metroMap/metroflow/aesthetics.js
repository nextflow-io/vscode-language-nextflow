// Aesthetics of the metro map (font, text size, color palette), editable through a panel
// and persisted in the browser.

import * as d3 from 'd3';

import { COLOR_VARIANTS, CUSTOM_PALETTE, DEFAULT_COLOR_VARIANT, getColor, getVariantOn, makeCustomVariant } from './color_utils.js';
import { storage, AESTHETICS_KEY } from './storage.js';

const STORAGE_KEY = AESTHETICS_KEY;

export const FONT_OPTIONS = [
    { label: "IBM Plex Sans", value: "'IBM Plex Sans', sans-serif" },
    { label: "System", value: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    { label: "Arial", value: "Arial, Helvetica, sans-serif" },
    { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
    { label: "Trebuchet MS", value: "'Trebuchet MS', sans-serif" },
    { label: "Georgia", value: "Georgia, serif" },
    { label: "Times New Roman", value: "'Times New Roman', Times, serif" },
    { label: "Courier New", value: "'Courier New', Courier, monospace" },
];

export const FONT_SIZE_RANGE = { min: 8, max: 24 };

export const DEFAULT_AESTHETICS = {
    fontFamily: FONT_OPTIONS[0].value,
    fontSize: 12,
    palette: DEFAULT_COLOR_VARIANT,
    customColors: COLOR_VARIANTS[DEFAULT_COLOR_VARIANT].base.slice(0, 5),
    // "grey" or "palette" (subworkflows tinted with the hues of the palette)
    subworkflowColors: "grey",
    // Nodes and their labels push each other away so they never overlap
    avoidOverlap: true,
};

// defaults: optional aesthetics given by the developer (see renderMetroflow), overridden by
// what the user saved in the browser
export function loadAesthetics(defaults = {}) {
    let saved = {};
    try {
        saved = JSON.parse(storage.getItem(STORAGE_KEY)) || {};
    } catch { }
    const aesthetics = { ...DEFAULT_AESTHETICS, ...defaults, ...saved };
    if (aesthetics.palette !== CUSTOM_PALETTE && !COLOR_VARIANTS[aesthetics.palette]) {
        aesthetics.palette = DEFAULT_COLOR_VARIANT;
    }
    return aesthetics;
}

export function saveAesthetics(aesthetics) {
    try {
        storage.setItem(STORAGE_KEY, JSON.stringify(aesthetics));
    } catch { }
}

export function clearAesthetics() {
    try {
        storage.removeItem(STORAGE_KEY);
    } catch { }
}

// Returns what applyColors expects: a palette name, or a variant built from the custom colors
export function getPaletteVariant(aesthetics) {
    return aesthetics.palette === CUSTOM_PALETTE ? makeCustomVariant(aesthetics.customColors) : aesthetics.palette;
}

const PANEL_STYLE = `
.metro-aesthetics-panel {
    position: absolute; top: 15px; right: 70px; z-index: 10000;
    width: 270px; max-height: calc(100% - 30px); overflow-y: auto;
    background: #fff; border-radius: 12px; box-shadow: 0 6px 20px rgba(0,0,0,0.2);
    padding: 14px 16px; font-family: system-ui, sans-serif; font-size: 13px; color: #343A40;
}
.metro-aesthetics-panel h6 { margin: 0; font-size: 14px; font-weight: 700; }
.metro-aesthetics-panel .ma-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.metro-aesthetics-panel .ma-field { margin-bottom: 12px; }
.metro-aesthetics-panel label.ma-label { display: flex; justify-content: space-between; font-weight: 600; margin-bottom: 4px; }
.metro-aesthetics-panel select, .metro-aesthetics-panel input[type=range] { width: 100%; }
.metro-aesthetics-panel select { padding: 4px 6px; border: 1px solid #DEE2E6; border-radius: 6px; background: #fff; }
.metro-aesthetics-panel .ma-palettes { display: flex; flex-direction: column; gap: 4px; }
.metro-aesthetics-panel .ma-palette {
    display: flex; justify-content: space-between; align-items: center; gap: 8px;
    padding: 5px 8px; border: 1px solid #DEE2E6; border-radius: 8px; background: #fff; cursor: pointer; text-align: left;
}
.metro-aesthetics-panel .ma-palette.active { border-color: #2BA461; box-shadow: 0 0 0 2px rgba(43,164,97,0.3); }
.metro-aesthetics-panel .ma-swatches { display: flex; gap: 3px; }
.metro-aesthetics-panel .ma-swatch { width: 12px; height: 12px; border-radius: 50%; }
.metro-aesthetics-panel .ma-custom { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 8px; }
.metro-aesthetics-panel .ma-color { position: relative; }
.metro-aesthetics-panel .ma-color input { width: 32px; height: 32px; padding: 0; border: 1px solid #DEE2E6; border-radius: 6px; cursor: pointer; }
.metro-aesthetics-panel .ma-color button {
    position: absolute; top: -6px; right: -6px; width: 16px; height: 16px; line-height: 14px; padding: 0;
    border: none; border-radius: 50%; background: #6C757D; color: #fff; font-size: 11px; cursor: pointer;
}
.metro-aesthetics-panel .ma-btn { border: 1px solid #DEE2E6; border-radius: 6px; background: #F8F9FA; padding: 4px 10px; cursor: pointer; }
.metro-aesthetics-panel .ma-close { border: none; background: none; font-size: 18px; line-height: 1; cursor: pointer; color: #6C757D; }
.metro-aesthetics-panel .ma-check { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
.metro-aesthetics-panel .ma-check input { margin-top: 2px; }
.metro-aesthetics-panel .ma-hint { color: #6C757D; font-size: 11px; margin-top: 4px; }
`;

function swatchesHTML(variant, count = 6) {
    return Array.from({ length: count }, (_, i) =>
        `<span class="ma-swatch" style="background:${getColor(i, variant)}"></span>`
    ).join("");
}

// Creates the aesthetics panel (hidden by default) inside container.
// onChange(aesthetics) is called whenever the user modifies a setting, onReset() when settings are reset.
// background: the color the map is drawn on, for which the palettes are shown
// Returns { toggle, hide, refresh }.
export function createAestheticsPanel(container, getAesthetics, onChange, onReset, background) {
    if (!document.getElementById("metro-aesthetics-style")) {
        const style = document.createElement("style");
        style.id = "metro-aesthetics-style";
        style.textContent = PANEL_STYLE;
        document.head.appendChild(style);
    }

    const panel = document.createElement("div");
    panel.className = "metro-aesthetics-panel";
    panel.hidden = true;
    container.appendChild(panel);

    // Clicks and drags inside the panel must not reach the map
    ["mousedown", "click", "dblclick", "wheel"].forEach(type =>
        panel.addEventListener(type, event => event.stopPropagation())
    );

    function update(changes) {
        onChange({ ...getAesthetics(), ...changes });
        refresh();
    }

    function refresh() {
        const aesthetics = getAesthetics();
        const fontOptions = FONT_OPTIONS.map(f =>
            `<option value="${f.value}" ${f.value === aesthetics.fontFamily ? "selected" : ""}>${f.label}</option>`
        ).join("");
        const palettes = Object.entries(COLOR_VARIANTS).map(([name, variant]) => [name, variant.label, name])
            .concat([[CUSTOM_PALETTE, "Custom", makeCustomVariant(aesthetics.customColors)]]);

        panel.innerHTML = `
            <div class="ma-header">
                <h6>Appearance</h6>
                <button type="button" class="ma-close" title="Close">&times;</button>
            </div>
            <div class="ma-field">
                <label class="ma-label">Font</label>
                <select class="ma-font">${fontOptions}</select>
            </div>
            <div class="ma-field">
                <label class="ma-label"><span>Text size</span><span class="ma-size-value">${aesthetics.fontSize}px</span></label>
                <input type="range" class="ma-size" min="${FONT_SIZE_RANGE.min}" max="${FONT_SIZE_RANGE.max}" step="1" value="${aesthetics.fontSize}">
            </div>
            <div class="ma-field">
                <label class="ma-label">Color palette</label>
                <div class="ma-palettes">
                    ${palettes.map(([name, label, variant]) => `
                        <button type="button" class="ma-palette ${name === aesthetics.palette ? "active" : ""}" data-palette="${name}">
                            <span>${label}</span><span class="ma-swatches">${swatchesHTML(getVariantOn(background, variant))}</span>
                        </button>`).join("")}
                </div>
                ${aesthetics.palette === CUSTOM_PALETTE ? `
                    <div class="ma-custom">
                        ${aesthetics.customColors.map((color, i) => `
                            <span class="ma-color">
                                <input type="color" value="${d3.color(color)?.formatHex() || "#000000"}" data-index="${i}" title="Color ${i + 1}">
                                <button type="button" data-remove="${i}" title="Remove">&times;</button>
                            </span>`).join("")}
                        <button type="button" class="ma-btn ma-add" title="Add a color">+</button>
                    </div>
                    <div class="ma-hint">Colors are used in this order, new ones are generated once they are all used.</div>
                ` : ""}
            </div>
            <div class="ma-field">
                <label class="ma-label">Subworkflow colors</label>
                <select class="ma-subworkflow-colors">
                    <option value="grey" ${aesthetics.subworkflowColors === "grey" ? "selected" : ""}>Grey</option>
                    <option value="palette" ${aesthetics.subworkflowColors === "palette" ? "selected" : ""}>From the palette</option>
                </select>
            </div>
            <div class="ma-field">
                <label class="ma-label">Layout</label>
                <label class="ma-check">
                    <input type="checkbox" class="ma-avoid-overlap" ${aesthetics.avoidOverlap ? "checked" : ""}>
                    <span>Prevent nodes and labels from overlapping</span>
                </label>
            </div>
            <button type="button" class="ma-btn ma-reset">Reset to default</button>
        `;

        panel.querySelector(".ma-close").addEventListener("click", () => { panel.hidden = true; });
        panel.querySelector(".ma-font").addEventListener("change", e => update({ fontFamily: e.target.value }));

        const sizeInput = panel.querySelector(".ma-size");
        // Live preview of the value while dragging, the map is redrawn once released
        sizeInput.addEventListener("input", e => { panel.querySelector(".ma-size-value").textContent = `${e.target.value}px`; });
        sizeInput.addEventListener("change", e => update({ fontSize: Number(e.target.value) }));

        panel.querySelector(".ma-avoid-overlap").addEventListener("change", e => update({ avoidOverlap: e.target.checked }));
        panel.querySelector(".ma-subworkflow-colors").addEventListener("change", e => update({ subworkflowColors: e.target.value }));
        panel.querySelectorAll(".ma-palette").forEach(btn =>
            btn.addEventListener("click", () => update({ palette: btn.dataset.palette }))
        );
        panel.querySelectorAll(".ma-color input").forEach(input =>
            input.addEventListener("change", e => {
                const customColors = [...getAesthetics().customColors];
                customColors[Number(e.target.dataset.index)] = e.target.value;
                update({ customColors });
            })
        );
        panel.querySelectorAll("[data-remove]").forEach(btn =>
            btn.addEventListener("click", () => {
                const customColors = getAesthetics().customColors.filter((_, i) => i !== Number(btn.dataset.remove));
                update({ customColors });
            })
        );
        panel.querySelector(".ma-add")?.addEventListener("click", () => {
            const customColors = getAesthetics().customColors;
            // Suggest the color that would have been generated next
            const next = getColor(customColors.length, makeCustomVariant(customColors));
            update({ customColors: [...customColors, next] });
        });
        panel.querySelector(".ma-reset").addEventListener("click", () => {
            onReset();
            refresh();
        });
    }

    refresh();

    return {
        toggle() {
            panel.hidden = !panel.hidden;
            if (!panel.hidden) refresh();
        },
        hide() {
            panel.hidden = true;
        },
        refresh,
    };
}
