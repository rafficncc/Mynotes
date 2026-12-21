import type { AppData, FamilyGroup, Member, Transaction } from './types';

/**
 * Family group without a server: every phone keeps its own data. The organiser shares an
 * invite code (group + members + allowances); each member shares an "update code" with the
 * spends they logged, and the organiser imports it. Imports are idempotent (merged by id).
 */

const INVITE = 'FFI1:';
const UPDATE = 'FFU1:';

/** UTF-8 text ⇄ base64 (also used by the encrypted storage). */
export function utf8ToBase64(text: string): string {
  return btoa(encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
}

export function base64ToUtf8(b64: string): string {
  const bytes = atob(b64.trim());
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += `%${bytes.charCodeAt(i).toString(16).padStart(2, '0')}`;
  return decodeURIComponent(out);
}

const encode = (obj: unknown) => utf8ToBase64(JSON.stringify(obj));
const decode = <T,>(s: string) => JSON.parse(base64ToUtf8(s)) as T;

export function newGroupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

interface InvitePayload {
  g: string;
  n: string;
  c: string;
  m: Member[];
}

export function makeInvite(group: FamilyGroup, members: Member[]): string {
  return INVITE + encode({ g: group.id, n: group.name, c: group.code, m: members } satisfies InvitePayload);
}

export function parseInvite(text: string): { group: FamilyGroup; members: Member[] } {
  const raw = text.trim();
  if (!raw.startsWith(INVITE)) throw new Error('This is not a FamilyFin invite code.');
  const p = decode<InvitePayload>(raw.slice(INVITE.length));
  return { group: { id: p.g, name: p.n, code: p.c, isAdmin: false }, members: p.m };
}

interface UpdatePayload {
  g: string;
  from: string;
  t: Transaction[];
}

const ownSpends = (data: AppData, memberId: string, since?: string) =>
  data.transactions.filter((x) => x.memberId === memberId && x.type !== 'transfer' && (!since || x.createdAt > since));

/** Spends recorded on this phone since its last update was shared: what the organiser hasn't got yet. */
export function unsentSpends(data: AppData, memberId: string): { count: number; total: number } {
  const t = ownSpends(data, memberId, data.group?.sentAt).filter((x) => x.type === 'expense');
  return { count: t.length, total: t.reduce((s, x) => s + x.amount, 0) };
}

/** Spends logged by `memberId` on this phone (optionally only since a date). */
export function makeUpdate(data: AppData, memberId: string, since?: string): string {
  if (!data.group) throw new Error('Join a family group first.');
  const t = ownSpends(data, memberId, since);
  return UPDATE + encode({ g: data.group.id, from: memberId, t } satisfies UpdatePayload);
}

export function parseUpdate(text: string, data: AppData): { memberId: string; transactions: Transaction[] } {
  const raw = text.trim();
  if (!raw.startsWith(UPDATE)) throw new Error('This is not a FamilyFin update code.');
  const p = decode<UpdatePayload>(raw.slice(UPDATE.length));
  if (data.group && p.g !== data.group.id) throw new Error('This update belongs to a different family group.');
  return { memberId: p.from, transactions: p.t };
}

/** Adds transactions not seen before; spends land in the organiser's "Family wallet" account. */
export function mergeTransactions(existing: Transaction[], incoming: Transaction[], accountId: string): { merged: Transaction[]; added: number } {
  const ids = new Set(existing.map((t) => t.id));
  const fresh = incoming.filter((t) => !ids.has(t.id)).map((t) => ({ ...t, accountId, toAccountId: undefined, emiPlanId: undefined }));
  return { merged: [...fresh, ...existing], added: fresh.length };
}

/** The FamilyFin code inside a pasted message (WhatsApp text around it is ignored). */
export const findCode = (text: string): string | undefined => text.match(/FF[IU]1:[A-Za-z0-9+/=]+/)?.[0];

/** The WhatsApp message: a short readable list for people, then the code for FamilyFin. */
export function updateMessage(data: AppData, member: Member, money: (n: number) => string): string {
  const fresh = ownSpends(data, member.id, data.group?.sentAt).filter((x) => x.type === 'expense');
  const total = fresh.reduce((s, x) => s + x.amount, 0);
  const named = fresh.slice(0, 3).map((x) => `${x.merchant || data.categories.find((c) => c.id === x.categoryId)?.name || 'Spend'} ${money(x.amount)}`);
  const more = fresh.length > 3 ? ` · +${fresh.length - 3} more` : '';
  const head = fresh.length ? `${fresh.length} new spend${fresh.length === 1 ? '' : 's'} · ${money(total)}\n${named.join(' · ')}${more}\n\n` : '';
  return `📥 FamilyFin update from ${member.name}\n${head}Copy this message, then open FamilyFin to add them.\n\n${makeUpdate(data, member.id)}`;
}

/** Spends in an update code this phone doesn't have yet (for the "Priya sent 6 spends" pop-up). */
export function newInUpdate(text: string, data: AppData): { memberId: string; transactions: Transaction[] } | undefined {
  const code = findCode(text);
  if (!code?.startsWith(UPDATE)) return undefined;
  try {
    const upd = parseUpdate(code, data);
    if (!data.group || upd.memberId === data.settings.currentMemberId) return undefined;
    const ids = new Set(data.transactions.map((t) => t.id));
    const fresh = upd.transactions.filter((t) => !ids.has(t.id) && t.type === 'expense');
    return fresh.length ? { memberId: upd.memberId, transactions: fresh } : undefined;
  } catch {
    return undefined;
  }
}
