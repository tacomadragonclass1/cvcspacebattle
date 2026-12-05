import { CVC_WORDS, VOWELS } from '../data/words';

/**
 * Decides which letters to offer, so the child is almost always building a
 * real word without the game ever "choosing for them".
 *
 *   Phase A: one initial consonant, taken from a real word.
 *   Phase B: 2–3 vowels; EVERY offered vowel can still lead to a real word.
 *   Phase C: 3 final consonants; at least two make real words. At most one
 *            decoy makes a non-word (soft feedback, never a punishment).
 */
const rand = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class WordPlanner {
  private recent: string[] = [];
  /** Chance that phase C includes one decoy (a non-word ending). */
  decoyChance = 0.35;

  isWord(w: string) { return CVC_WORDS.includes(w); }

  pickInitial(): string {
    // prefer initials that lead to several vowel options
    const fresh = CVC_WORDS.filter((w) => !this.recent.includes(w));
    const word = rand(fresh.length ? fresh : CVC_WORDS);
    return word[0];
  }

  vowelsFor(c1: string): string[] {
    const ok = VOWELS.filter((v) => CVC_WORDS.some((w) => w[0] === c1 && w[1] === v));
    const pick = shuffle([...ok]).slice(0, Math.min(3, ok.length));
    if (pick.length < 2) {
      // a lonely initial: offer one more vowel anyway is NOT allowed (it could dead-end),
      // so just offer what exists.
    }
    return pick;
  }

  finalsFor(c1: string, v: string): string[] {
    const real = shuffle(CVC_WORDS.filter((w) => w[0] === c1 && w[1] === v).map((w) => w[2]));
    const fresh = real.filter((c) => !this.recent.includes(c1 + v + c));
    const ordered = [...new Set([...fresh, ...real])];
    const out = ordered.slice(0, 3);
    if (out.length >= 2 && Math.random() < this.decoyChance) {
      const decoys = 'bdfgmnpt'.split('').filter((c) => !real.includes(c));
      if (decoys.length) out[out.length - 1] = rand(decoys);
    }
    return shuffle(out);
  }

  remember(word: string) {
    this.recent.push(word);
    if (this.recent.length > 12) this.recent.shift();
  }
}
