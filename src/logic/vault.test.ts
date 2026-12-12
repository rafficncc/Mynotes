import { describe, expect, it } from 'vitest';
import { buildDemoData, demoFor } from './demo';
import { looksSecret, readiness, VAULT_CATEGORIES, vaultHtml, vaultMoney, vaultRows, vaultTotals } from './vault';

const on = new Date(2026, 10, 27);
const data = buildDemoData(on);

describe('money vault', () => {
  it('shows app items once, merged with the details the user added', () => {
    const rows = vaultRows(data);
    const salary = rows.filter((r) => r.key === 'bank');
    expect(salary).toHaveLength(1);
    expect(salary[0].nominee).toBe('Priya (wife)');
    expect(salary[0].extra?.last4).toBe('4321');
    // app items without user details still appear (e.g. money lent to Ravi)
    expect(rows.some((r) => r.section === 'lent' && r.title.startsWith('Ravi'))).toBe(true);
  });

  it('demo data covers every topic, counting "I don’t have this"', () => {
    const r = readiness(data);
    const rows = vaultRows(data);
    const missing = VAULT_CATEGORIES.filter((c) => !rows.some((x) => x.section === c.key) && !(data.settings.vaultNA ?? []).includes(c.key)).map((c) => c.key);
    expect(missing).toEqual([]);
    expect(r.total).toBe(VAULT_CATEGORIES.length);
    expect(r.percent).toBe(100);
  });

  it('flags items with no nominee', () => {
    const r = readiness({ ...data, vault: [] });
    expect(r.missingNominee.some((x) => x.title === 'Salary account')).toBe(true);
    expect(r.percent).toBeLessThan(100);
  });

  it('spots secrets', () => {
    expect(looksSecret('ATM PIN is 1234')).toBe(true);
    expect(looksSecret('card 4111 1111 1111 1111')).toBe(true);
    expect(looksSecret('Key in the steel box')).toBe(false);
  });

  it('builds the family file with Start here first and escaped text', () => {
    const html = vaultHtml({ ...data, vault: [...data.vault, { id: 'x', section: 'other', title: '<b>x</b>', detail: '' }] }, (n) => `₹${n}`, 'Me', on);
    expect(html.indexOf('Start here')).toBeLessThan(html.indexOf('Bank accounts'));
    expect(html).toContain('Rajesh (brother)');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('still builds the file when an entry or the owner has no text', () => {
    const broken = { id: 'y', section: 'other', title: undefined, detail: undefined, contact: undefined } as unknown as (typeof data.vault)[number];
    expect(() => vaultHtml({ ...data, vault: [...data.vault, broken] }, String, undefined as unknown as string, on)).not.toThrow();
  });

  it('prints who the copy is for on every page', () => {
    const html = vaultHtml(data, String, 'Me', on, false, 'Priya <wife>');
    expect(html).toContain('PREPARED FOR PRIYA &lt;WIFE&gt;');
    expect(html).toContain('for <b>Priya &lt;wife&gt;</b>');
    expect(vaultHtml(data, String, 'Me', on)).not.toContain('PREPARED FOR');
  });
});

describe('own topics', () => {
  it('adds custom topics and groups to readiness, rows and the family file', () => {
    const d = {
      ...data,
      settings: { ...data.settings, vaultCustom: [{ key: 'custom-a1', group: 'Business', label: 'Chit fund' }] },
      vault: [...data.vault, { id: 'c1', section: 'custom-a1', title: 'Sree Gokulam chit', detail: 'Monthly ₹10,000', nominee: 'Priya' }],
    };
    expect(readiness(d).total).toBe(VAULT_CATEGORIES.length + 1);
    expect(vaultRows(d).find((r) => r.key === 'c1')?.section).toBe('custom-a1');
    const html = vaultHtml(d, String, 'Me', on);
    expect(html).toContain('Business');
    expect(html).toContain('Chit fund');
    // deleting the topic keeps the item, under "Anything else"
    const removed = { ...d, settings: { ...d.settings, vaultCustom: [] } };
    expect(vaultRows(removed).find((r) => r.key === 'c1')?.section).toBe('other');
  });
});

describe('values in another currency', () => {
  it('shows them in their own currency and totals each currency apart', () => {
    expect(vaultMoney(12000, 'USD', String)).toBe('$12,000');
    expect(vaultMoney(500000, 'INR', String)).toBe('₹5,00,000');
    expect(vaultMoney(25, undefined, (n) => `AED ${n}`)).toBe('AED 25');
    const d = { ...data, accounts: [], policies: [], vault: [{ id: 'a', section: 'other', title: 'ESOP', detail: '', value: 12000, currency: 'USD' }, { id: 'b', section: 'other', title: 'Gold', detail: '', value: 900 }] };
    expect(vaultHtml(d, (n) => `AED ${n}`, 'Me', on)).toMatch(/>AED \d+ · \$12,000</);
  });
});

describe('fields per topic', () => {
  it('leaves values of papers and people out of the totals', () => {
    const d = { ...data, accounts: [], policies: [], vault: [{ id: 'w', section: 'will', title: 'Will', detail: '', value: 777777 }] };
    expect(vaultHtml(d, (n) => `AED ${n}`, 'Me', on)).not.toContain('777777');
    expect(VAULT_CATEGORIES.find((c) => c.key === 'contact')).toMatchObject({ contactLabel: 'Phone', hide: ['value', 'holder', 'where'] });
  });
});

describe('vault topics for investments', () => {
  it('files each investment under its own topic, once, with totals per currency', () => {
    const rows = vaultRows(data);
    const of = (key: string) => rows.filter((r) => r.key === key);
    expect(of('ppf').map((r) => r.section)).toEqual(['ppf']);
    expect(of('epf').map((r) => r.section)).toEqual(['epf']);
    expect(of('stocks').map((r) => r.section)).toEqual(['stocks']);
    expect(of('mf').map((r) => r.section)).toEqual(['mutual_fund']);
    // the PPF details typed in the vault sit on the app's PPF account (no second PPF row)
    expect(rows.filter((r) => r.section === 'ppf')).toHaveLength(1);
    expect(of('ppf')[0].nominee).toBe('Aarav (son)');
  });
  it('two countries: the NRE details join the app’s NRE account; totals kept per currency', () => {
    const two = demoFor(on, 'AED', 'INR', 22.6);
    const d = { ...two, settings: { ...two.settings, currencyCode: 'AED', homeCurrency: 'INR' } };
    const rows = vaultRows(d);
    expect(rows.filter((r) => /NRE/.test(r.title))).toHaveLength(1);
    const t = vaultTotals(rows, VAULT_CATEGORIES, (n) => `AED ${n}`);
    expect(t.assets).toMatch(/^AED .* · ₹/);
  });
});
