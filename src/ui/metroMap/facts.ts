import type { Condition } from "@shared/pipelineGraph";

/**
 * What is known of some expressions when conditions hold, to tell when two
 * steps can't be in the same run. By expression, e.g. `params.aligner`: the
 * values that it can have if they are known, and those that it can't have.
 */
export type Facts = Map<string, { allowed?: string[]; denied: string[] }>;

/** What conditions tell, or null if they contradict each other. */
export function getFacts(conditions: Condition[]): Facts | null {
  let facts: Facts | null = new Map();
  for (const { text, negated } of conditions) {
    // a condition is itself an expression that is true or false
    const parts =
      negated || split(text, "||").length > 1 ? [] : split(text, "&&");
    const found = [
      isTrue(text, !negated),
      ...(parts.length > 1 ? parts : [text]).map((t) => read(t, !negated))
    ];
    for (const fact of found) {
      facts = facts && mergeFacts(facts, new Map([fact]));
    }
  }
  return facts;
}

/** The facts that hold when both do, or null if they can't. */
export function mergeFacts(a: Facts, b: Facts): Facts | null {
  const merged: Facts = new Map(a);
  for (const [expression, fact] of b) {
    const other = a.get(expression);
    if (!other) {
      merged.set(expression, fact);
      continue;
    }
    const denied = [...new Set([...other.denied, ...fact.denied])];
    const allowed = (other.allowed ?? fact.allowed)?.filter(
      (v) => (fact.allowed ?? [v]).includes(v) && !denied.includes(v)
    );
    if (allowed?.length === 0) return null;
    merged.set(expression, { allowed, denied });
  }
  return merged;
}

type Entry = [string, { allowed?: string[]; denied: string[] }];

const isTrue = (expression: string, value: boolean): Entry => [
  expression,
  { allowed: [String(value)], denied: [] }
];

/**
 * Read `x`, `!x`, `x == 'a'`, `x != 'a'`, `x in ['a', 'b']`, or alternatives
 * for the same expression. Anything else is only known to be true or false.
 */
function read(text: string, value: boolean): Entry {
  const expression = unwrap(text);
  const not = /^!\s*([\w.]+|\(.*\))$/.exec(expression);
  if (not && (/^[\w.]+$/.test(not[1]) || unwrap(not[1]) !== not[1])) {
    return read(not[1], !value);
  }

  const options = split(expression, "||").map(readValues);
  const [first] = options;
  if (
    first &&
    options.every(
      (o) => o?.of === first.of && (o.equal || options.length === 1)
    )
  ) {
    const values = options.flatMap((o) => o!.values);
    return [
      first.of,
      first.equal === value
        ? { allowed: values, denied: [] }
        : { denied: values }
    ];
  }
  return isTrue(expression, value);
}

function readValues(text: string) {
  const match =
    /^([\w.]+)\s*(?:(==|!=)\s*(['"][^'"]*['"])|in\s*\[([^\]]*)\])$/.exec(
      unwrap(text)
    );
  if (!match) return null;
  const [, of, operator, value, list] = match;
  const items = (value ?? list).split(",").map((item) => item.trim());
  if (!items.every((item) => /^(['"])[^'"$]*\1$/.test(item))) return null;
  return {
    of,
    equal: operator !== "!=",
    values: items.map((item) => item.slice(1, -1))
  };
}

/** Split an expression at an operator, except in brackets and strings. */
function split(text: string, operator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === "\\") i++;
      else if (char === quote) quote = "";
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if ("([{".includes(char)) {
      depth++;
    } else if (")]}".includes(char)) {
      depth--;
    } else if (depth === 0 && text.startsWith(operator, i)) {
      parts.push(text.slice(start, i));
      start = i + operator.length;
      i = start - 1;
    }
  }
  return [...parts, text.slice(start)].map((part) => part.trim());
}

/** Remove the parentheses around an expression. */
function unwrap(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) return trimmed;
  let depth = 0;
  for (let i = 0; i < trimmed.length - 1; i++) {
    if (trimmed[i] === "(") depth++;
    else if (trimmed[i] === ")") depth--;
    if (depth === 0) return trimmed; // e.g. (a) || (b)
  }
  return unwrap(trimmed.slice(1, -1));
}
