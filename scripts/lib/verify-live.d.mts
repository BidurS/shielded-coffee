export const PAYMENT_PAGE: RegExp;
export const PAYMENT_PAGES: string[];
export const BEACON_HOST: string;
export function pageAssets(html: string, origin: string): string[];
export function inlineHash(body: string): string;
export function checkPage(
  html: string,
  allow: { origin: string; pageUrl?: string; isFile: (path: string) => boolean; external: Set<string>; hashes: Set<string>; beacon: boolean },
): { problems: string[]; files: string[]; inline: string[] };
export function headerRules(text: string): { path: string; headers: [string, string][] }[];
export function pinPaymentScripts(csp: string, origin: string): string;
export function expectedPolicies(rules: { path: string; headers: [string, string][] }[], path: string, origin: string, o?: { worker?: boolean }): string[];
export function missingPolicies(served: string | null, expected: string[]): string[];
export function policyChange(served: string | null, expected: string): string;
export const CLOUDFLARE_INJECTED: [RegExp, string][];
export function withSource(finding: string): string;
export function referencedAssets(text: string): string[];
export function compareAssets(live: Map<string, string>, local: Map<string, string>): { ok: string[]; missing: string[]; differ: string[] };
export function crawlAssets(start: string[], readText: (path: string) => Promise<string | null>, limit?: number): Promise<string[]>;
