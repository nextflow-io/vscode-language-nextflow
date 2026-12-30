import type { RoutesConfig } from "@shared/pipelineGraph";
import { getFacts, mergeFacts, type Facts } from "./facts";
import { connectionId, type MetroMap } from "./metroMap";

/** A route that the author of the pipeline named. */
export interface NamedRoute {
  name: string;
  color?: string;
  /** The ids of the connections that are on it. */
  connections: Set<string>;
}

/** A process or subworkflow that is named in the file. */
interface Step {
  /** The stations that it consists of. */
  nodes: string[];
  facts: Facts;
}

/**
 * Find the connections of each route. It consists of every step on a path from
 * its start to its stations, between them, and after any of them, except those
 * whose conditions contradict the ones of its stations.
 *
 * A route that can't be found has no connections, and a warning tells why.
 */
export function findNamedRoutes(
  { from, routes }: RoutesConfig,
  map: MetroMap
): { routes: NamedRoute[]; warnings: string[] } {
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const { A, B } of map.edges) {
    outgoing.set(A, [...(outgoing.get(A) ?? []), B]);
    incoming.set(B, [...(incoming.get(B) ?? []), A]);
  }
  const factsOf = new Map(map.nodes.map((n) => [n.id, getFacts(n.conditions)]));

  function findNodes(route: RoutesConfig["routes"][number]): Set<string> {
    const steps = route.through.map((name) => findStep(name, map));
    const facts = steps.reduce<Facts | null>(
      (all, step) => all && mergeFacts(all, step.facts),
      new Map()
    );
    if (!facts) {
      throw new Error("the conditions of its steps contradict each other");
    }
    const canBeOn = (id: string) => {
      const other = factsOf.get(id);
      return !!other && mergeFacts(facts, other) !== null;
    };
    const after = (nodes: string[]) => walk(nodes, outgoing, canBeOn);
    const before = (nodes: string[]) => walk(nodes, incoming, canBeOn);

    const found = new Set<string>();
    const start = route.from ?? from;
    if (start === undefined) {
      before(steps[0].nodes).forEach((id) => found.add(id));
    }
    const names =
      start === undefined ? route.through : [start, ...route.through];
    const stops =
      start === undefined ? steps : [findStep(start, map), ...steps];
    for (let i = 1; i < stops.length; i++) {
      const leading = before(stops[i].nodes);
      const between = [...after(stops[i - 1].nodes)].filter((id) =>
        leading.has(id)
      );
      if (between.length === 0) {
        throw new Error(`${names[i]} does not follow ${names[i - 1]}`);
      }
      between.forEach((id) => found.add(id));
    }
    for (const { nodes } of steps) {
      after(nodes).forEach((id) => found.add(id));
    }
    return found;
  }

  const warnings: string[] = [];
  const named = routes.map((route): NamedRoute => {
    let nodes = new Set<string>();
    try {
      nodes = findNodes(route);
    } catch (e) {
      warnings.push(`${route.name}: ${(e as Error).message}`);
    }
    return {
      name: route.name,
      color: route.color,
      connections: new Set(
        map.edges
          .filter(({ A, B }) => nodes.has(A) && nodes.has(B))
          .map(connectionId)
      )
    };
  });
  return { routes: named, warnings };
}

/** Find a step by its name, or the end of it. */
function findStep(name: string, map: MetroMap): Step {
  const matches = (item: { qualifiedName: string }) =>
    item.qualifiedName === name || item.qualifiedName.endsWith(`:${name}`);
  const nodes = map.nodes.filter((n) => matches(n) || n.id === name);
  const subworkflows = Object.values(map.subworkflows).filter(matches);
  const found = [...nodes, ...subworkflows];
  // a workflow can call the same step in several branches
  const names = [...new Set(found.map((item) => item.qualifiedName))];
  if (names.length === 0) {
    throw new Error(`there is no process or subworkflow ${name}`);
  }
  if (names.length > 1) {
    throw new Error(`${name} can be ${names.join(" or ")}`);
  }
  return {
    nodes: [...nodes.map((n) => n.id), ...subworkflows.flatMap((s) => s.nodes)],
    // the conditions of several calls don't hold together
    facts: (found.length === 1 && getFacts(found[0].conditions)) || new Map()
  };
}

/** The given nodes and what they lead to, as far as it is accepted. */
function walk(
  nodes: string[],
  next: Map<string, string[]>,
  accept: (id: string) => boolean
): Set<string> {
  const found = new Set(nodes.filter(accept));
  // a set also visits what is added to it meanwhile
  for (const id of found) {
    next
      .get(id)
      ?.filter(accept)
      .forEach((other) => found.add(other));
  }
  return found;
}
