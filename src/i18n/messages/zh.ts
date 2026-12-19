import type { Messages } from './en';
import { coffee } from './zh/coffee';
import { shared } from './zh/shared';

export const zh: Messages = { ...shared, ...coffee };
