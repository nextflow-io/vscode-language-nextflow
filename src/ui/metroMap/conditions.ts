import { findShortcuts } from "./layout";
import type { MetroMap } from "./metroMap";

/**
 * The conditions of a map from the most to the least prominent, so that the
 * main ones get the colors of the palette, and the others generated ones.
 *
 * Which lines are shown, and their conditions, depend on which subworkflows
 * are collapsed, but colors should not change with them. So the lines are
 * counted at each level of nesting, as if the deeper subworkflows were
 * collapsed. A level weighs half as much as the one that contains it, since
 * the outer levels are those that are readable. Shortcuts are thin, so they
 * don't count.
 */
export function rankConditions(map: Omit<MetroMap, "conditions">): string[] {
  const conditionOf = new Map<string, string | undefined>(
    map.nodes.map((node) => [node.id, node.condition])
  );
  // the subworkflows that contain each node, outermost first
  const groups = new Map<string, string[]>(map.nodes.map((n) => [n.id, []]));
  const depth = (path: string) => path.split(".").length;
  const paths = Object.keys(map.subworkflows).sort(
    (a, b) => depth(a) - depth(b)
  );
  // as in MetroFlow, so that a path is not mistaken for the id of a node
  const shownAs = (path: string) => `collapsed-${path}`;
  for (const path of paths) {
    const { nodes, condition } = map.subworkflows[path];
    conditionOf.set(shownAs(path), condition);
    nodes.forEach((id) => groups.get(id)?.push(shownAs(path)));
  }

  const weights = new Map<string, number>();
  for (const condition of conditionOf.values()) {
    if (condition !== undefined) {
      weights.set(condition, 0);
    }
  }
  const levels = Math.max(0, ...paths.map(depth));
  for (let level = 0; level <= levels; level++) {
    const shown = (id: string) => groups.get(id)?.[level] ?? id;
    const lines = new Map<string, { A: string; B: string }>();
    for (const edge of map.edges) {
      const [A, B] = [shown(edge.A), shown(edge.B)];
      if (A !== B) {
        lines.set(`${A}__${B}`, { A, B });
      }
    }
    const shortcuts = findShortcuts([...lines.values()]);
    const weight = 1 / (lines.size - shortcuts.size) / 2 ** level;
    for (const line of lines.values()) {
      const condition = conditionOf.get(line.A);
      if (condition !== undefined && !shortcuts.has(line)) {
        weights.set(condition, weights.get(condition)! + weight);
      }
    }
  }
  // conditions of equal weight stay in the order of the workflow
  return [...weights.keys()].sort((a, b) => weights.get(b)! - weights.get(a)!);
}
