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

// Decoy endings (the wrong choice in the final-sound group) must make a word
// that is NOT real. These are real (or slang, or rude) three-letter words that
// aren't in the list above, so a decoy may never spell one: telling a child
// "mom" or "fat" isn't a word would teach the wrong thing. Checked against a
// dictionary, plus slang and anything we'd never want glowing on screen.
export const NOT_DECOYS = new Set(`
bam ban ben bib bid bob bog bon bop bub bum cab cam cog con cud dab dam dan did
dim din dod don dub dud dun fad fag fat feb fen fib fob fop fum gab gad gag gam
gap gem gun gut hag han hap hem him hob hom hub hun jab jag jan jed jim jon jot
jut kim kin lab lad lag lam len lim lin lit lob lop meg mid mig min mit mob mot
mum nab nag nan nat ned nob non nun pam pap pep pip pod pub pug put ram reb rep
ret rib rig rim ron rum rut sag sam san sap sen sib sin sod son sop sud sup tab
tad tam tat ted tid tim tit tog tom ton tot tum tun vat wad wan wit yap yen yet zig
bod bap cad com cum cun dat dom dum fab fam fap fem fug gat gen hep hon jap jib
kip mag mam med mod mom nom nub ped pom pud rad ref reg rem rin rog sed sim tut
vag veg wat yep yup zit
`.split(/\s+/).filter(Boolean));
