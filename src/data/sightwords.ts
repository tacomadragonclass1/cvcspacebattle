// High-frequency sight words that break loose from the boss.
//
// Each word names the reward it gives (ids in rewards.ts). Add words freely;
// a word whose reward id is unknown is skipped with a console warning.
export interface SightWordDef { word: string; reward: string }

export const SIGHT_WORDS: SightWordDef[] = [
  { word: 'the', reward: 'heal' },
  { word: 'and', reward: 'shield' },
  { word: 'is', reward: 'overcharge' },
  { word: 'you', reward: 'wingman' },
  { word: 'to', reward: 'multiplier' },
  { word: 'see', reward: 'heal' },
  { word: 'we', reward: 'shield' },
  { word: 'can', reward: 'overcharge' },
  { word: 'go', reward: 'wingman' },
  { word: 'my', reward: 'multiplier' },
  { word: 'up', reward: 'heal' },
  { word: 'look', reward: 'shield' },
  { word: 'said', reward: 'overcharge' },
  { word: 'here', reward: 'wingman' },
  { word: 'come', reward: 'multiplier' },
  { word: 'play', reward: 'heal' },
  { word: 'like', reward: 'shield' },
  { word: 'where', reward: 'overcharge' },
  { word: 'jump', reward: 'wingman' },
  { word: 'help', reward: 'multiplier' },
  { word: 'one', reward: 'life' },
  { word: 'two', reward: 'heal' },
  { word: 'away', reward: 'shield' },
  { word: 'little', reward: 'overcharge' },
  { word: 'all', reward: 'heal' },
  { word: 'for', reward: 'wingman' },
];
