import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALLOWED_PORTFOLIO_HOSTS, CURRENCY_CODES, SERVICE_CATEGORIES, LIMITS, ORDER_TRANSITIONS, MAX_DUE_DAYS, STAGE_KEYS } from '../src/lib/marketplaceValidation';

/**
 * The Security Rules cannot import TypeScript, so shared constants are duplicated there.
 * These tests fail if the two copies drift apart. They need no emulator.
 */
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const listIn = (fnName: string): string[] => {
  const start = rules.indexOf(`function ${fnName}`);
  expect(start).toBeGreaterThan(-1);
  const body = rules.slice(start, rules.indexOf('}', start));
  const match = body.match(/\[([^\]]*)\]/);
  expect(match).not.toBeNull();
  return [...(match as RegExpMatchArray)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
};

describe('firestore.rules stays in sync with the client', () => {
  it('currency list matches CURRENCY_CODES', () => {
    expect([...listIn('validCurrency')].sort()).toEqual([...CURRENCY_CODES].sort());
  });
  it('category list matches SERVICE_CATEGORIES', () => {
    expect([...listIn('validCategory')].sort()).toEqual([...SERVICE_CATEGORIES].sort());
  });
  it('portfolio allowlist domains stay synced with client hosts', () => {
    const apexDomains = [...new Set(ALLOWED_PORTFOLIO_HOSTS.map(h => h.replace(/^www\./, '')))];
    const fnStart = rules.indexOf('function validPortfolioUrl');
    const fnBody = rules.slice(fnStart, rules.indexOf('}', fnStart));
    for (const domain of apexDomains) {
      expect(fnBody, domain).toContain(domain.replace('.', '\\\\.'));
    }
    expect(fnBody).toContain('str(u, 12, 160)');
  });
  it('does not allow a wallet, payment or balance concept anywhere', () => {
    for (const word of ['wallet', 'escrow', 'payout', 'paystack', 'balance']) expect(rules.toLowerCase().includes(word), word).toBe(false);
  });
  it('allows no public listing of profiles or restriction statuses, keeps statuses auth-only, and denies everything by default', () => {
    expect(rules).toContain('allow list: if false;');
    const rsMatch = rules.match(/match \/restriction_statuses\/\{uid\} \{[\s\S]*?\n    \}/);
    expect(rsMatch).not.toBeNull();
    const rsBlock = rsMatch![0];
    expect(rsBlock).toContain('allow get: if signedIn();');
    expect(rsBlock).toContain('allow list: if false;');
    expect(rsBlock).toContain("hasOnly(['restricted', 'updatedAt'])");
    expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  });
  it('admin is decided only by the custom claim', () => {
    expect(rules).toContain("request.auth.token.get('admin', false) == true");
    expect(rules).not.toMatch(/role\s*==\s*'admin'/);
  });
  it('mirrors the 90-day deadline and the stage-timestamp keys', () => {
    expect(rules).toContain(`duration.value(${MAX_DUE_DAYS}, 'd')`);
    for (const key of Object.values(STAGE_KEYS)) expect(rules, String(key)).toContain(String(key));
  });
  it('every client transition exists in the rules text', () => {
    for (const [from, tos] of Object.entries(ORDER_TRANSITIONS)) {
      for (const to of tos) expect(rules.includes(`status == '${from}' && request.resource.data.status == '${to}'`), `${from}->${to}`).toBe(true);
    }
  });
  it('mirrors the main length limits', () => {
    expect(rules).toContain(`str(d.title, ${LIMITS.title.min}, ${LIMITS.title.max})`);
    expect(rules).toContain(`str(d.description, ${LIMITS.description.min}, ${LIMITS.description.max})`);
  });
});
