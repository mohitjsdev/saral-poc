export type Mark = 'yes' | 'no' | 'partial';

export interface CompareRow {
  label: string;
  saral: { mark: Mark; text: string };
  seed: { mark: Mark; text: string };
  exchange: { mark: Mark; text: string };
}

export const COMPARE_ROWS: CompareRow[] = [
  {
    label: 'No seed phrase to write down',
    saral: { mark: 'yes', text: 'Sign in with Google or email' },
    seed: { mark: 'no', text: '12–24 words, forever' },
    exchange: { mark: 'yes', text: 'Username + password' },
  },
  {
    label: 'No single point of failure',
    saral: { mark: 'yes', text: 'Your device + 15 nodes in 3 clusters' },
    seed: { mark: 'no', text: 'Your phrase is everything' },
    exchange: { mark: 'no', text: 'The exchange’s servers' },
  },
  {
    label: 'Only you can move your funds',
    saral: { mark: 'yes', text: 'Nodes alone can’t sign' },
    seed: { mark: 'partial', text: 'Anyone with the phrase can' },
    exchange: { mark: 'no', text: 'The exchange can' },
  },
  {
    label: 'Lose your phone, keep your money',
    saral: { mark: 'yes', text: 'Recover with your backup factor' },
    seed: { mark: 'partial', text: 'Only if the phrase is safe' },
    exchange: { mark: 'yes', text: 'Via support' },
  },
  {
    label: 'Rotate keys without a new address',
    saral: { mark: 'yes', text: 'One tap (RSS)' },
    seed: { mark: 'no', text: 'New wallet, move everything' },
    exchange: { mark: 'no', text: 'Not in your control' },
  },
  {
    label: 'A leaked secret can be revoked',
    saral: { mark: 'yes', text: 'Delete the factor, refresh' },
    seed: { mark: 'no', text: 'A leaked phrase is game over' },
    exchange: { mark: 'partial', text: 'Reset password, hope' },
  },
  {
    label: 'Key split with threshold math',
    saral: { mark: 'yes', text: 'Shamir 3-of-5 × 3 clusters' },
    seed: { mark: 'no', text: 'One key, one place' },
    exchange: { mark: 'partial', text: 'Unknown, internal' },
  },
];
