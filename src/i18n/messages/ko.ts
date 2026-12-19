import type { Messages } from './en';
import { coffee } from './ko/coffee';
import { shared } from './ko/shared';

export const ko: Messages = { ...shared, ...coffee };
