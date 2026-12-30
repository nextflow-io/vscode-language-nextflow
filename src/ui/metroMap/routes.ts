import { mergeFacts, type Facts } from "./facts";
import type { LayoutEdge } from "./layout";

/** How many of the longest chains into a station are extended further. */
const MAX_CHAINS = 16;

/** Lines that follow each other, from the last one. */
interface Chain {
  edge: LayoutEdge;
  previous?: Chain;
  length: number;
  facts: Facts;
}

/**
 * Split lines into routes, i.e. chains of lines, at most `count` of them. The
 * first one is the longest into the main end of the map, which is the one that
 * the most stations lead to. Then each is the longest of the remaining lines.
 *
 * `factsOf` gives what the conditions of a station tell, if they can hold. The
 * stations of a route don't contradict each other, as far as this tells.
 */
export function findRoutes<T extends LayoutEdge>(
  edges: T[],
  count: number,
  factsOf: (id: string) => Facts | null
): T[][] {
  const mainEnd = findMainEnd(edges);
  const routes: T[][] = [];
  let remaining = edges;
  while (remaining.length > 0 && routes.length < count) {
    const chainsInto = findChains(remaining, factsOf);
    const longest = (chains: Chain[]) =>
      chains.reduce<Chain | undefined>(
        (a, b) => (a && a.length >= b.length ? a : b),
        undefined
      );
    const route =
      (routes.length === 0 && longest(chainsInto.get(mainEnd!) ?? [])) ||
      longest([...chainsInto.values()].flatMap((chains) => chains[0] ?? []));
    if (!route) break;

    const used = new Set<LayoutEdge>();
    for (let c: Chain | undefined = route; c; c = c.previous) used.add(c.edge);
    routes.push(remaining.filter((edge) => used.has(edge)));
    remaining = remaining.filter((edge) => !used.has(edge));
  }
  return routes;
}

/** The longest chains into each station, longest first. */
function findChains(
  edges: LayoutEdge[],
  factsOf: (id: string) => Facts | null
): Map<string, Chain[]> {
  const incoming = groupByEnd(edges);
  const found = new Map<string, Chain[]>();
  const chainsInto = (id: string): Chain[] => {
    const known = found.get(id);
    if (known) return known;
    found.set(id, []); // so that a cycle ends
    const chains: Chain[] = [];
    const end = factsOf(id);
    for (const edge of incoming.get(id) ?? []) {
      const start = factsOf(edge.A);
      const facts = start && end && mergeFacts(start, end);
      if (facts) chains.push({ edge, length: 1, facts });
      for (const previous of chainsInto(edge.A)) {
        const facts = end && mergeFacts(previous.facts, end);
        if (facts) {
          chains.push({ edge, previous, length: previous.length + 1, facts });
        }
      }
    }
    chains.sort((a, b) => b.length - a.length).splice(MAX_CHAINS);
    found.set(id, chains);
    return chains;
  };
  for (const id of incoming.keys()) chainsInto(id);
  return found;
}

function findMainEnd(edges: LayoutEdge[]): string | undefined {
  const incoming = groupByEnd(edges);
  const starts = new Set(edges.map((edge) => edge.A));
  let mainEnd: string | undefined;
  let most = 0;
  for (const end of incoming.keys()) {
    if (starts.has(end)) continue;
    const leading = new Set([end]);
    // a set also visits what is added to it meanwhile
    for (const id of leading) {
      incoming.get(id)?.forEach((edge) => leading.add(edge.A));
    }
    if (leading.size > most) {
      most = leading.size;
      mainEnd = end;
    }
  }
  return mainEnd;
}

function groupByEnd(edges: LayoutEdge[]): Map<string, LayoutEdge[]> {
  const byEnd = new Map<string, LayoutEdge[]>();
  for (const edge of edges) {
    byEnd.set(edge.B, [...(byEnd.get(edge.B) ?? []), edge]);
  }
  return byEnd;
}

/**
 * Give a color, by its index, to each route. `previous` has the last color of
 * each connection, and is updated. A line stands for several of them if it is
 * between collapsed subworkflows. A route has the color that most of its
 * connections had, so that colors change little when a subworkflow is
 * collapsed or expanded. The first routes, i.e. the main ones, choose first.
 */
export function assignColors<T extends { connections: string[] }>(
  routes: T[][],
  previous: Map<string, number>
): number[] {
  const colors: number[] = [];
  const taken = new Set<number>();
  routes.forEach((route, index) => {
    const counts = new Map<number, number>();
    for (const id of route.flatMap((line) => line.connections)) {
      const color = previous.get(id);
      if (color !== undefined && !taken.has(color)) {
        counts.set(color, (counts.get(color) ?? 0) + 1);
      }
    }
    const [best] = [...counts].sort((a, b) => b[1] - a[1]);
    if (best) {
      colors[index] = best[0];
      taken.add(best[0]);
    }
  });
  let next = 0;
  routes.forEach((route, index) => {
    if (colors[index] === undefined) {
      while (taken.has(next)) next++;
      colors[index] = next;
      taken.add(next);
    }
    for (const id of route.flatMap((line) => line.connections)) {
      previous.set(id, colors[index]);
    }
  });
  return colors;
}
