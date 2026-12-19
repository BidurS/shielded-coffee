import { Fragment, type ReactNode } from 'react';
import { useT } from './context';
import type { MessageKey, RichParams } from './core';

type TagFn = (children: ReactNode) => ReactNode;

const nodes = (parts: (string | ReactNode)[]) => parts.map((p, i) => <Fragment key={i}>{p}</Fragment>);

/**
 * A message with React inside it: values may be elements, and <tag>…</tag> in the message is drawn
 * by `tags[tag]` (never parsed as HTML). A tag with no renderer shows its text.
 */
export function Trans<K extends MessageKey>({ k, values, tags }: { k: K; values?: RichParams<K, ReactNode>; tags?: Record<string, TagFn> }) {
  const t = useT();
  const parts = t.rich<ReactNode>(k, (values ?? {}) as Record<string, unknown>, (name, children) => {
    const draw = tags?.[name];
    const inner = <>{nodes(children)}</>;
    return draw ? draw(inner) : inner;
  });
  return <>{nodes(parts)}</>;
}
