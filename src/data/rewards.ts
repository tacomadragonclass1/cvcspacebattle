// What a sight word does when collected. `kind` selects the code path in
// game/Rewards.ts; everything else here is tuning.
export type RewardKind = 'heal' | 'shield' | 'overcharge' | 'wingman' | 'multiplier' | 'life';

export interface RewardDef {
  id: string;
  kind: RewardKind;
  label: string;        // shown in the pickup callout
  color: number;        // callout + burst colour
  seconds?: number;     // duration for timed rewards
  amount?: number;      // heal amount / multiplier factor
}

export const REWARDS: RewardDef[] = [
  { id: 'heal', kind: 'heal', label: 'REPAIR', color: 0x5dffa8, amount: 2 },
  // Power-ups are KEPT — across sectors — until the ship is lost.
  // shield: absorbs one hit per pickup (stacks to 3). wingman: stays until shot down.
  { id: 'shield', kind: 'shield', label: 'SHIELD', color: 0x6fd8ff, amount: 1 },
  { id: 'overcharge', kind: 'overcharge', label: 'OVERCHARGE', color: 0xffb347 },
  { id: 'wingman', kind: 'wingman', label: 'WINGMAN', color: 0xc6a2ff },
  { id: 'multiplier', kind: 'multiplier', label: 'SCORE UP', color: 0xffe066, amount: 1 },
  { id: 'life', kind: 'life', label: 'EXTRA LIFE', color: 0xff7eb6 },
];
