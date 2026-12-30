import * as vscode from "vscode";
import { randomUUID } from "crypto";

import type { PipelineGraph, SavedLayout } from "../../shared/pipelineGraph";

/**
 * Build the page of the metro map, which is drawn by `src/ui/metroMap`.
 *
 * @param savedLayout what the user changed in this map before
 */
export function buildMetroMapPreview(
  graph: PipelineGraph,
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  savedLayout?: SavedLayout
): string {
  const nonce = randomUUID();
  const uri = (...segments: string[]) =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...segments));

  // MetroFlow sets inline styles, and draws its exports on data and blob
  // images. The layout engine is WebAssembly.
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `img-src ${webview.cspSource} data: blob:`,
    `font-src ${webview.cspSource}`
  ].join("; ");

  // The data is read as text, so it only has to be kept from closing its tag
  const json = (value: unknown) =>
    JSON.stringify(value).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html>
  <head>
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="${uri("media", "metroMap.css")}">
  </head>
  <body>
    <div id="metroflow-container"></div>
    <img class="metroflow-logo on-light" src="${uri("images", "metroflow_logo.png")}" alt="MetroFlow">
    <img class="metroflow-logo on-dark" src="${uri("images", "metroflow_logo_white_text.png")}" alt="MetroFlow">
    <script type="application/json" id="metro-map-data">${json(graph)}</script>
    <script type="application/json" id="metro-map-layout">${json(savedLayout ?? null)}</script>
    <script nonce="${nonce}" src="${uri("media", "metroMap.js")}"></script>
  </body>
</html>`;
}
