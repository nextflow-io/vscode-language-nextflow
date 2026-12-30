import { load } from "js-yaml";
import * as vscode from "vscode";

import type { RoutesConfig } from "../../shared/pipelineGraph";

/** The file that names the routes of the metro map, in a pipeline. */
export const ROUTES_FILE = "assets/metro_map.yml";

export const isRoutesFile = (uri: vscode.Uri) =>
  uri.path.endsWith(`/${ROUTES_FILE}`);

/**
 * Read the routes of the pipeline that a script belongs to, from the closest
 * file in the folders that contain it. Null if there is none. Throws if it is
 * not valid.
 */
export async function readRoutes(script: string): Promise<RoutesConfig | null> {
  const uri = vscode.Uri.parse(script);
  const root = vscode.workspace.getWorkspaceFolder(uri)?.uri.path;
  let folder = vscode.Uri.joinPath(uri, "..");
  for (;;) {
    const content = await readFile(vscode.Uri.joinPath(folder, ROUTES_FILE));
    if (content !== null) return parseRoutes(content);
    const parent = vscode.Uri.joinPath(folder, "..");
    if (!root || folder.path === root || parent.path === folder.path) {
      return null;
    }
    folder = parent;
  }
}

async function readFile(uri: vscode.Uri): Promise<string | null> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return null;
  }
}

export function parseRoutes(content: string): RoutesConfig {
  const config = object(load(content), "the file");
  if (!Array.isArray(config.routes)) {
    throw new Error("`routes` must be a list");
  }
  const routes = config.routes.map((item, i) => {
    const route = object(item, `route ${i + 1}`);
    const name = text(route.name, `\`name\` of route ${i + 1}`);
    const { through, color } = route;
    if (!Array.isArray(through) || through.length === 0) {
      throw new Error(`\`through\` of ${name} must be a list of steps`);
    }
    if (
      color !== undefined &&
      !(typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))
    ) {
      throw new Error(`\`color\` of ${name} must be like "#0570b0", in quotes`);
    }
    return {
      name,
      color,
      through: through.map((step) => text(step, `\`through\` of ${name}`)),
      from: optionalText(route.from, `\`from\` of ${name}`)
    };
  });
  return { from: optionalText(config.from, "`from`"), routes };
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${what} must have named fields`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") {
    throw new Error(`${what} must be text`);
  }
  return value;
}

const optionalText = (value: unknown, what: string) =>
  value === undefined ? undefined : text(value, what);
