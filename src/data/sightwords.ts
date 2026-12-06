// High-frequency sight words that break loose from the boss.
//
// Just the words: the REWARD is chosen when a word breaks loose, from what the
// ship needs right then (game/Tokens.ts rewardForNow: repair, shield, now and
// then a wingman). Add words freely.
export interface SightWordDef { word: string }

export const SIGHT_WORDS: SightWordDef[] = [
  { word: 'the' }, { word: 'and' }, { word: 'is' }, { word: 'you' }, { word: 'to' }, { word: 'see' },
  { word: 'we' }, { word: 'can' }, { word: 'go' }, { word: 'my' }, { word: 'up' }, { word: 'look' },
  { word: 'said' }, { word: 'here' }, { word: 'come' }, { word: 'play' }, { word: 'like' }, { word: 'where' },
  { word: 'jump' }, { word: 'help' }, { word: 'one' }, { word: 'two' }, { word: 'away' }, { word: 'little' },
  { word: 'all' }, { word: 'for' },
];
