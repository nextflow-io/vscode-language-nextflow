// Controls of the metro map (fullscreen, export, collapse, appearance, layout file...), built by
// metroflow itself so that the map works the same wherever it is embedded.

import { copyPNG, downloadPNG, downloadSVG } from './actions.js';

// Every control, in display order. Groups are separated by a gap.
export const CONTROLS = [
    { name: "fullscreen", label: "Fullscreen", group: 0 },
    { name: "export", label: "Export Map", group: 0 },
    { name: "expand", label: "Expand Subworkflows", group: 1 },
    { name: "collapse", label: "Collapse Subworkflows", group: 1 },
    { name: "highlight", label: "Highlight Paths", group: 1 },
    { name: "appearance", label: "Appearance", group: 2 },
    { name: "downloadLayout", label: "Download Layout", group: 3 },
    { name: "uploadLayout", label: "Upload Layout", group: 3 },
    { name: "resetLayout", label: "Reset Layout", group: 3 },
];

// Icons (24x24, drawn with the current color)
const ICONS = {
    fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    export: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    expand: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    collapse: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
    highlight: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    appearance: '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r="1" fill="currentColor"/><circle cx="17.5" cy="10.5" r="1" fill="currentColor"/><circle cx="6.5" cy="12.5" r="1" fill="currentColor"/><circle cx="8.5" cy="7.5" r="1" fill="currentColor"/>',
    downloadLayout: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    uploadLayout: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    resetLayout: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
};

const STYLE = `
.metroflow-toolbar {
    position: absolute; top: 15px; right: 15px; z-index: 9999;
    display: flex; flex-direction: column; gap: 12px;
}
.metroflow-toolbar .metroflow-gap { height: 12px; }
.metroflow-toolbar .metroflow-btn {
    position: relative; width: 42px; height: 42px; padding: 0; border: none; border-radius: 50%;
    background: rgba(255, 255, 255, 0.85); color: #212529; box-shadow: 0 3px 8px rgba(0, 0, 0, 0.2);
    display: flex; justify-content: center; align-items: center; cursor: pointer; transition: 0.2s;
}
.metroflow-toolbar .metroflow-btn:hover { background: #fff; transform: scale(1.07); }
.metroflow-toolbar .metroflow-btn.active { background: #2BA461; color: #fff; box-shadow: 0 0 0 2px rgba(43, 164, 97, 0.4); }
.metroflow-toolbar .metroflow-icon {
    position: static; width: 18px; height: 18px; fill: none; stroke: currentColor;
    stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; background: none;
}
.metroflow-toolbar .metroflow-btn::after {
    content: attr(data-tooltip); position: absolute; right: 110%; top: 50%; transform: translateY(-50%);
    background: #000; color: #fff; padding: 4px 8px; font: 12px system-ui, sans-serif; border-radius: 6px;
    white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity 0.2s;
}
.metroflow-toolbar .metroflow-btn:hover::after { opacity: 1; }

.metroflow-export-panel {
    position: absolute; top: 15px; right: 70px; z-index: 10000; width: 270px;
    background: #fff; border-radius: 12px; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2);
    padding: 14px 16px; font-family: system-ui, sans-serif; font-size: 13px; color: #343A40;
}
.metroflow-export-panel h6 { margin: 0; font-size: 14px; font-weight: 700; }
.metroflow-export-panel .mf-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.metroflow-export-panel .mf-close { border: none; background: none; font-size: 18px; line-height: 1; cursor: pointer; color: #6C757D; }
.metroflow-export-panel .mf-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 7px 0; border-top: 1px solid #F1F3F5; }
.metroflow-export-panel .mf-row small { display: block; color: #6C757D; font-size: 11px; }
.metroflow-export-panel .mf-actions { display: flex; gap: 4px; }
.metroflow-export-panel button.mf-action { border: 1px solid #DEE2E6; border-radius: 6px; background: #F8F9FA; padding: 4px 8px; cursor: pointer; font-size: 12px; }
.metroflow-export-panel button.mf-action:hover { background: #E9ECEF; }
.metroflow-export-panel .mf-status { min-height: 16px; margin-top: 6px; font-size: 12px; color: #2BA461; }
.metroflow-export-panel .mf-status.error { color: #C0392B; }
`;

function injectStyle() {
    if (document.getElementById("metroflow-toolbar-style")) return;
    const style = document.createElement("style");
    style.id = "metroflow-toolbar-style";
    style.textContent = STYLE;
    document.head.appendChild(style);
}

// Keeps clicks, drags and wheel events inside an element from reaching the map
function isolate(element) {
    ["mousedown", "click", "dblclick", "wheel", "contextmenu"].forEach(type =>
        element.addEventListener(type, event => event.stopPropagation())
    );
}

// Creates the toolbar in root.
//   actions: { name: function } for each control (uploadLayout receives the chosen File)
//   names: the controls to show (default: all of them)
// Returns { setActive(name, active) }.
export function createToolbar(root, actions, names = CONTROLS.map(c => c.name)) {
    injectStyle();

    const toolbar = document.createElement("div");
    toolbar.className = "metroflow-toolbar";
    isolate(toolbar);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "application/json";
    fileInput.hidden = true;
    fileInput.addEventListener("change", () => {
        if (fileInput.files[0]) actions.uploadLayout(fileInput.files[0]);
        fileInput.value = "";
    });
    toolbar.appendChild(fileInput);

    const buttons = {};
    let previousGroup = null;
    CONTROLS.filter(c => names.includes(c.name) && actions[c.name]).forEach(control => {
        if (previousGroup !== null && control.group !== previousGroup) {
            const gap = document.createElement("div");
            gap.className = "metroflow-gap";
            toolbar.appendChild(gap);
        }
        previousGroup = control.group;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "metroflow-btn";
        button.dataset.tooltip = control.label;
        button.setAttribute("aria-label", control.label);
        button.innerHTML = `<svg class="metroflow-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[control.name]}</svg>`;
        button.addEventListener("click", () => {
            if (control.name === "uploadLayout") fileInput.click();
            else actions[control.name](button);
        });
        buttons[control.name] = button;
        toolbar.appendChild(button);
    });

    root.appendChild(toolbar);

    return {
        setActive(name, active) {
            buttons[name]?.classList.toggle("active", active);
        },
    };
}

// Panel to export the map as SVG or PNG (download or copy to the clipboard).
//   pngScales: the PNG resolutions offered, among 1, 2 and 3 (default: all)
//   copy: whether PNGs can also be copied to the clipboard (default: true)
// Returns { toggle, hide }.
export function createExportPanel(root, svgEl, { pngScales = [1, 2, 3], copy = true } = {}) {
    injectStyle();

    const panel = document.createElement("div");
    panel.className = "metroflow-export-panel";
    panel.hidden = true;
    isolate(panel);

    const pngFormats = [
        { scale: 1, label: "Standard", hint: "Good for web & email" },
        { scale: 2, label: "High quality (2x)", hint: "Presentations & HD screens" },
        { scale: 3, label: "Ultra quality (3x)", hint: "Best for printing" },
    ].filter(f => pngScales.includes(f.scale));
    panel.innerHTML = `
        <div class="mf-header">
            <h6>Export the map</h6>
            <button type="button" class="mf-close" title="Close">&times;</button>
        </div>
        <div class="mf-row">
            <div>Vector (SVG)<small>Highest quality, scales to any size</small></div>
            <div class="mf-actions"><button type="button" class="mf-action" data-format="svg">Download</button></div>
        </div>
        ${pngFormats.map(f => `
        <div class="mf-row">
            <div>PNG – ${f.label}<small>${f.hint}</small></div>
            <div class="mf-actions">
                <button type="button" class="mf-action" data-format="png" data-scale="${f.scale}">Download</button>
                ${copy ? `<button type="button" class="mf-action" data-format="copy" data-scale="${f.scale}">Copy</button>` : ""}
            </div>
        </div>`).join("")}
        <div class="mf-status"></div>
    `;
    root.appendChild(panel);

    const status = panel.querySelector(".mf-status");
    function showStatus(message, isError = false) {
        status.textContent = message;
        status.classList.toggle("error", isError);
    }

    panel.querySelector(".mf-close").addEventListener("click", () => { panel.hidden = true; });
    panel.querySelectorAll(".mf-action").forEach(button =>
        button.addEventListener("click", async () => {
            const scale = Number(button.dataset.scale || 1);
            try {
                showStatus("Preparing…");
                if (button.dataset.format === "svg") {
                    downloadSVG(svgEl);
                    showStatus("✓ SVG downloaded");
                } else {
                    const copy = button.dataset.format === "copy";
                    const used = copy ? await copyPNG(svgEl, scale) : await downloadPNG(svgEl, scale);
                    // a map too big for the canvas is exported at a lower resolution
                    const reduced = used < scale ? ` at ${used.toFixed(1)}x (the largest size the browser can draw)` : "";
                    showStatus(`✓ PNG (${scale}x) ${copy ? "copied to the clipboard" : "downloaded"}${reduced}`);
                }
            } catch (error) {
                console.error("Export error:", error);
                showStatus(error.message || "Export failed, see the console for details.", true);
            }
        })
    );

    return {
        toggle() {
            panel.hidden = !panel.hidden;
            showStatus("");
        },
        hide() {
            panel.hidden = true;
        },
    };
}
