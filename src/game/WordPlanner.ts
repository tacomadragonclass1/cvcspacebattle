import { CVC_WORDS, NOT_DECOYS, VOWELS } from '../data/words';

/**
 * Decides which letters to offer, so the child is almost always building a
 * real word without the game ever "choosing for them".
 *
 *   Phase A: one initial consonant, taken from a real word.
 *   Phase B: 2–3 vowels; EVERY offered vowel can still lead to a real word.
 *   Phase C: final consonants, and here the child must really CHOOSE: one or
 *            two make real words, and ALWAYS one decoy makes a non-word. Pick
 *            the decoy and the ending falls off (no weapon); a second chance
 *            (one real, one decoy) comes in the open space before the boss.
 */
const rand = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class WordPlanner {
  private recent: string[] = [];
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

  /** A consonant that spells a NON-word after c1+v (never a real or rude word). */
  decoyFor(c1: string, v: string): string | null {
    const ok = 'bdfgmnpt'.split('').filter((c) => !this.isWord(c1 + v + c) && !NOT_DECOYS.has(c1 + v + c));
    return ok.length ? rand(ok) : null;
  }

  /** Real endings (up to `real`) plus exactly one decoy, shuffled. */
  finalsFor(c1: string, v: string, real = 2): string[] {
    const all = shuffle(CVC_WORDS.filter((w) => w[0] === c1 && w[1] === v).map((w) => w[2]));
    const fresh = all.filter((c) => !this.recent.includes(c1 + v + c));
    const out = [...new Set([...fresh, ...all])].slice(0, real);
    const decoy = this.decoyFor(c1, v);
    if (decoy) out.push(decoy);
    return shuffle(out);
  }

  remember(word: string) {
    this.recent.push(word);
    if (this.recent.length > 12) this.recent.shift();
  }
}
