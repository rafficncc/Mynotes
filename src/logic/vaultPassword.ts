/** Family-file password rules: long enough, not guessable, and easy to say out loud when suggested. */

const COMMON = ['123456', '1234567', '12345678', '123456789', '1234567890', 'password', 'password1', 'qwerty', 'qwerty123', 'abc123', 'abcd1234', 'iloveyou', '111111', '000000', 'familyfin', 'family123', 'welcome', 'admin123'];

const WORDS = [
  'mango', 'river', 'tiger', 'lotus', 'coconut', 'monsoon', 'peacock', 'banyan', 'harbour', 'camel', 'desert', 'falcon', 'jasmine', 'pepper', 'saffron', 'ginger',
  'orange', 'silver', 'garden', 'temple', 'island', 'rocket', 'pencil', 'window', 'castle', 'sunset', 'cricket', 'blanket', 'kettle', 'lantern', 'meadow', 'valley',
  'button', 'candle', 'dolphin', 'feather', 'guitar', 'hammock', 'jungle', 'koala', 'ladder', 'marble', 'nutmeg', 'olive', 'parrot', 'pickle', 'rainbow', 'sparrow',
];

/** What's wrong with a password, or null when it's fine. `names`: family names in the file, which are easy to guess. */
export function passwordProblem(pw: string, names: string[] = []): string | null {
  const p = pw.trim().toLowerCase();
  if (p.length < 8) return 'Use at least 8 characters.';
  if (COMMON.includes(p) || /^(.)\1+$/.test(p) || '01234567890123456789'.includes(p) || 'abcdefghijklmnopqrstuvwxyz'.includes(p)) return 'That password is too easy to guess.';
  if (/^(19[4-9]\d|20[0-4]\d)$/.test(p.replace(/\D/g, '')) && p.replace(/[^a-z]/g, '').length < 4) return 'Don’t use a birth year. It’s easy to guess.';
  const name = names.map((n) => n.toLowerCase().replace(/\(.*\)/, '').trim()).find((n) => n.length >= 3 && p.includes(n));
  if (name) return `Don’t use a family name (${name}). It’s easy to guess.`;
  return null;
}

/** 0 = weak, 1 = okay, 2 = strong. */
export function passwordStrength(pw: string, names: string[] = []): 0 | 1 | 2 {
  if (passwordProblem(pw, names)) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  return pw.length >= 14 || (pw.length >= 10 && kinds >= 3) ? 2 : 1;
}

/** An easy-to-say phrase like "Mango-River-Tiger-42". `rand(n)` must return a secure random integer below n. */
export function suggestPassword(rand: (n: number) => number): string {
  const word = () => {
    const w = WORDS[rand(WORDS.length)];
    return w[0].toUpperCase() + w.slice(1);
  };
  return `${word()}-${word()}-${word()}-${10 + rand(90)}`;
}
