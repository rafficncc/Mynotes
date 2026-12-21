/** iPhone email apps we can open with a filled-in draft (by label from MailComposer.getClients). Values arrive URL-encoded. */
const COMPOSE: Record<string, (to: string, subject: string, body: string) => string> = {
  Gmail: (t, s, b) => `googlegmail://co?to=${t}&subject=${s}&body=${b}`,
  Outlook: (t, s, b) => `ms-outlook://compose?to=${t}&subject=${s}&body=${b}`,
  'Yahoo Mail': (t, s, b) => `ymail://mail/compose?to=${t}&subject=${s}&body=${b}`,
  Spark: (t, s, b) => `readdle-spark://compose?recipient=${t}&subject=${s}&body=${b}`,
};

/** A deep link that opens `label`'s compose screen, or undefined for apps we can't fill in. */
export function composeUrl(label: string, mail: { to: string; subject: string; body: string }): string | undefined {
  const e = encodeURIComponent;
  return COMPOSE[label]?.(e(mail.to), e(mail.subject), e(mail.body));
}

/** Apps to offer: Apple Mail plus any app we can fill in. */
export const offerable = (labels: string[]) => labels.filter((l) => l === 'Apple Mail' || COMPOSE[l]);
