import { describe, expect, it } from 'vitest';
import { composeUrl, offerable } from './mailApps';

describe('mail apps', () => {
  const mail = { to: 'a@b.com', subject: 'Bug: x & y', body: 'Line 1\nLine 2' };
  it('builds Gmail and Spark compose links', () => {
    expect(composeUrl('Gmail', mail)).toBe('googlegmail://co?to=a%40b.com&subject=Bug%3A%20x%20%26%20y&body=Line%201%0ALine%202');
    expect(composeUrl('Spark', mail)).toBe('readdle-spark://compose?recipient=a%40b.com&subject=Bug%3A%20x%20%26%20y&body=Line%201%0ALine%202');
    expect(composeUrl('Airmail', mail)).toBeUndefined();
  });
  it('offers only apps we can fill in', () => {
    expect(offerable(['Airmail', 'Apple Mail', 'Gmail', 'Outlook'])).toEqual(['Apple Mail', 'Gmail', 'Outlook']);
  });
});
