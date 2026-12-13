import { normalize } from './text';
import type { Account, Bill, Transaction } from './types';

/** What is special about an entry, shown as a tag on it (everyday spends get none). */
export type TxnTag = 'loan_emi' | 'card_bill' | 'sip' | 'emergency' | 'insurance' | 'bill';

export const TAG_LABEL: Record<TxnTag, string> = {
  loan_emi: '🏦 Loan EMI',
  card_bill: '💳 Card bill',
  sip: '📈 SIP',
  emergency: '🛟 Emergency fund',
  insurance: '🛡 Insurance',
  bill: '🔁 Bill',
};

/** Tagger for a set of accounts and saved bills. */
export function txnTagger(accounts: Account[], bills: Bill[]): (t: Transaction) => TxnTag | undefined {
  const acc = new Map(accounts.map((a) => [a.id, a]));
  const billNames = new Set(bills.map((b) => normalize(b.name)));
  return (t) => {
    if (t.person) return undefined;
    if (t.type === 'transfer') {
      const from = acc.get(t.accountId);
      const to = acc.get(t.toAccountId ?? '');
      if (to?.type === 'loan') return 'loan_emi';
      if (to?.type === 'credit_card' && from?.type !== 'credit_card') return 'card_bill';
      if (t.planKey?.startsWith('plan-ef') || t.note === 'Emergency fund top-up') return 'emergency';
      // A transfer into a fund with SIPs set up, or noted as a SIP
      if (to?.type === 'investment' && (to.sips?.length || to.sipAmount || /\bSIP\b/i.test(t.note ?? ''))) return 'sip';
      return undefined;
    }
    if (t.type !== 'expense') return undefined;
    if (t.categoryId === 'insurance') return 'insurance';
    if (t.merchant && billNames.has(normalize(t.merchant))) return 'bill';
    return undefined;
  };
}
