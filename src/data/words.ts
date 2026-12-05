// Curated CVC words the game accepts as "real".
//
// Edit freely: one word per entry, lowercase, exactly three letters,
// consonant-vowel-consonant. The game derives every letter it offers from this
// list (see game/WordPlanner.ts), so adding a word is all it takes for its
// letters to start appearing. Keep it age-appropriate: anything in this list
// can appear trailing behind the ship in huge letters.
export const CVC_WORDS: string[] = `
cat bat hat mat rat sat pat fan can man pan ran tan van cap map nap tap lap
bag rag tag wag jam ham yam dad had mad pad sad bad rap gas wax yak
bed red fed led wed hen pen ten men den jet net pet set vet wet get let met
leg peg beg web yes bet
pig big dig fig jig wig pin tin bin fin win kid lid hid rid lip hip dip zip
sip tip rip hit sit bit fit kit pit six mix fix
dog log fog hog jog box fox pot hot dot cot not lot rot top hop mop pop cop
cob job rob sob nod god? rod cod
sun bun fun run gun? cup pup bug hug jug mug rug tug dug cut nut hut but
gum hum sum yum mud bud cub tub rub sub bus pun
`.split(/\s+/).filter((w) => w.length === 3 && !w.includes('?'));

// Words left out on purpose (marked with ? above, filtered out): not wrong
// English, just not what we want glowing behind a spaceship for a five-year-old.

export const VOWELS = ['a', 'e', 'i', 'o', 'u'] as const;
export const isVowel = (ch: string) => (VOWELS as readonly string[]).includes(ch);
