/**
 * English: the source of truth and the fallback for every other language. Keys are flat and dotted
 * (<area>.<thing>). Other languages are typed against this object, so a key missing from a
 * translation fails typecheck.
 */
import { coffee } from './en/coffee';
import { shared } from './en/shared';

export const en = { ...shared, ...coffee } as const;

export type MessageKey = keyof typeof en;
export type Messages = { readonly [K in MessageKey]: string };
