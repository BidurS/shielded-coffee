import type { Messages } from './en';
import { coffee } from './vi/coffee';
import { shared } from './vi/shared';

export const vi: Messages = { ...shared, ...coffee };
