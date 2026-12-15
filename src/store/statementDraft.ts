import type { StatementItem } from '../logic/pdfStatement';

/** Hands a read statement from the chat to the review screen and back (kept in memory only). */
let draft: { items: StatementItem[]; accountId: string; onAdd: (items: StatementItem[]) => void } | null = null;

export const setStatementDraft = (d: typeof draft) => {
  draft = d;
};

export const statementDraft = () => draft;
