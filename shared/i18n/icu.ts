/**
 * A small subset of ICU MessageFormat, enough for the site's messages:
 *
 *   {name}                                  a value (already formatted, or a React node via Trans)
 *   {n, plural, =0 {…} one {# item} other {# items}}   # is n in the language's digits
 *   {kind, select, a {…} b {…} other {…}}
 *   <link>…</link>, <b/>                    rich-text tags, rendered by the caller (never as HTML)
 *   '{'  ''                                 an apostrophe quotes a brace, tag or #; '' is one '
 *
 * A plain apostrophe elsewhere ("Anoma's") is literal. The same parser checks every translation in
 * the tests: same arguments, same plural/select arguments, same tags as the English message.
 */
import { fmtFor } from './format';
import { LOCALE_META, type Locale } from './locales';

export type Node =
  | string
  | { t: 'arg'; name: string }
  | { t: 'pound' }
  | { t: 'plural'; name: string; opts: Record<string, Node[]> }
  | { t: 'select'; name: string; opts: Record<string, Node[]> }
  | { t: 'tag'; name: string; children: Node[] };

export class IcuError extends Error {}

export function parse(src: string): Node[] {
  let i = 0;
  const fail = (why: string): never => {
    throw new IcuError(`${why} at ${i} in ${JSON.stringify(src)}`);
  };
  const ws = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const ident = () => {
    const m = /^[A-Za-z_][\w]*/.exec(src.slice(i));
    if (!m) fail('expected a name');
    i += m![0].length;
    return m![0];
  };

  /** Message text until `}` (when nested) or `</` of the enclosing tag. */
  function message(inPlural: boolean, closeTag: string | null): Node[] {
    const out: Node[] = [];
    let text = '';
    const flush = () => {
      if (text) out.push(text);
      text = '';
    };
    while (i < src.length) {
      const c = src[i];
      if (c === "'") {
        const next = src[i + 1];
        if (next === "'") {
          text += "'";
          i += 2;
          continue;
        }
        if (next === '{' || next === '}' || next === '<' || (inPlural && next === '#')) {
          const end = src.indexOf("'", i + 1);
          if (end < 0) fail('unterminated quote');
          text += src.slice(i + 1, end);
          i = end + 1;
          continue;
        }
        text += c;
        i++;
        continue;
      }
      if (c === '}') break;
      if (c === '{') {
        flush();
        out.push(argument());
        continue;
      }
      if (c === '#' && inPlural) {
        flush();
        out.push({ t: 'pound' });
        i++;
        continue;
      }
      if (c === '<') {
        if (src.startsWith('</', i)) {
          if (closeTag === null) fail('unexpected closing tag');
          break;
        }
        const m = /^<([A-Za-z][\w]*)(\s*\/)?>/.exec(src.slice(i));
        if (m) {
          flush();
          i += m[0].length;
          if (m[2]) {
            out.push({ t: 'tag', name: m[1], children: [] });
            continue;
          }
          const children = message(inPlural, m[1]);
          const close = `</${m[1]}>`;
          if (!src.startsWith(close, i)) fail(`expected ${close}`);
          i += close.length;
          out.push({ t: 'tag', name: m[1], children });
          continue;
        }
      }
      text += c;
      i++;
    }
    flush();
    return out;
  }

  function argument(): Node {
    i++; // {
    ws();
    const name = ident();
    ws();
    if (src[i] === '}') {
      i++;
      return { t: 'arg', name };
    }
    if (src[i] !== ',') fail('expected , or }');
    i++;
    ws();
    const kind = ident();
    if (kind !== 'plural' && kind !== 'select') fail(`unsupported argument type ${kind}`);
    ws();
    if (src[i] !== ',') fail('expected ,');
    i++;
    const opts: Record<string, Node[]> = {};
    for (;;) {
      ws();
      if (src[i] === '}') {
        i++;
        break;
      }
      const m = /^(=\d+|[A-Za-z_][\w-]*)/.exec(src.slice(i));
      if (!m) fail('expected a selector');
      i += m![0].length;
      ws();
      if (src[i] !== '{') fail('expected {');
      i++;
      opts[m![0]] = message(kind === 'plural', null);
      if (src[i] !== '}') fail('expected }');
      i++;
    }
    if (!opts.other) fail(`${kind} without other`);
    return { t: kind as 'plural' | 'select', name, opts };
  }

  const out = message(false, null);
  if (i < src.length) fail('unexpected }');
  return out;
}

export interface Shape {
  args: Set<string>;
  plurals: Set<string>;
  selects: Set<string>;
  tags: Set<string>;
}

/** The arguments and tags a message uses: a translation must use exactly the same. */
export function shape(nodes: Node[], into: Shape = { args: new Set(), plurals: new Set(), selects: new Set(), tags: new Set() }): Shape {
  for (const n of nodes) {
    if (typeof n === 'string') continue;
    if (n.t === 'arg') into.args.add(n.name);
    else if (n.t === 'plural' || n.t === 'select') {
      (n.t === 'plural' ? into.plurals : into.selects).add(n.name);
      for (const o of Object.values(n.opts)) shape(o, into);
    } else if (n.t === 'tag') {
      into.tags.add(n.name);
      shape(n.children, into);
    }
  }
  return into;
}

const pluralRules = new Map<Locale, Intl.PluralRules>();
const rules = (l: Locale) => {
  let r = pluralRules.get(l);
  if (!r) pluralRules.set(l, (r = new Intl.PluralRules(LOCALE_META[l].intl)));
  return r;
};

export type Values = Record<string, unknown>;
export type TagRender<T> = (name: string, children: (string | T)[]) => string | T;

/**
 * Renders parsed nodes. Strings come back joined; anything else (React nodes from values or tags)
 * comes back in an array the caller places as children.
 */
export function render<T = never>(nodes: Node[], values: Values, locale: Locale, tag?: TagRender<T>, pound?: number): (string | T)[] {
  const out: (string | T)[] = [];
  const push = (x: string | T) => {
    if (typeof x === 'string' && typeof out[out.length - 1] === 'string') out[out.length - 1] += x;
    else out.push(x);
  };
  for (const n of nodes) {
    if (typeof n === 'string') push(n);
    else if (n.t === 'pound') push(pound === undefined ? '#' : fmtFor(locale).int(pound));
    else if (n.t === 'arg') {
      const v = values[n.name];
      push(v === undefined || v === null ? `{${n.name}}` : typeof v === 'number' ? fmtFor(locale).int(v) : typeof v === 'string' ? v : (v as T));
    } else if (n.t === 'plural') {
      const v = Number(values[n.name]);
      const opt = n.opts[`=${v}`] ?? n.opts[rules(locale).select(v)] ?? n.opts.other;
      for (const x of render(opt, values, locale, tag, v)) push(x);
    } else if (n.t === 'select') {
      const opt = n.opts[String(values[n.name])] ?? n.opts.other;
      for (const x of render(opt, values, locale, tag, pound)) push(x);
    } else {
      const children = render(n.children, values, locale, tag, pound);
      if (tag) push(tag(n.name, children));
      else for (const x of children) push(x);
    }
  }
  return out;
}

// ─── types: the arguments of an English literal ───

type Trim<S extends string> = S extends ` ${infer R}` ? Trim<R> : S extends `${infer R} ` ? Trim<R> : S;
type Mode = 'T' | 'A';
/** The next brace in S: which one, and the text after it. */
type Next<S extends string> = S extends `${infer A}{${infer B}`
  ? A extends `${string}}${infer A2}`
    ? ['}', `${A2}{${B}`]
    : ['{', B]
  : S extends `${string}}${infer B}`
    ? ['}', B]
    : ['', ''];
type Scan<S extends string, Stack extends Mode[], Acc extends string> =
  Next<S> extends [infer C, infer R extends string]
    ? C extends ''
      ? Acc
      : Stack extends [...infer P extends Mode[], 'A']
        ? C extends '{'
          ? Scan<R, [...Stack, 'T'], Acc>
          : Scan<R, P, Acc>
        : C extends '}'
          ? Stack extends [...infer P extends Mode[], 'T']
            ? Scan<R, P, Acc>
            : Acc
          : R extends `${infer Head}}${infer Tail}`
            ? Head extends `${infer N},${infer After}`
              ? Scan<`${After}}${Tail}`, [...Stack, 'A'], Acc | Trim<N>>
              : Scan<Tail, Stack, Acc | Trim<Head>>
            : Acc
    : Acc;

/** The argument names of a message literal (plural and select arguments included). */
export type ArgNames<S extends string> = string extends S ? string : S extends `${string}{${string}` ? Scan<S, [], never> : never;
