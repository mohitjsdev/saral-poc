/** Global site settings. URLs come from env vars (see .env.example). */
export const SITE = {
  name: 'Saral',
  url: import.meta.env.PUBLIC_SITE_URL || 'https://saral.example',
  walletUrl: import.meta.env.PUBLIC_WALLET_URL || 'https://wallet.saral.example',
  title: 'Saral: your crypto key is never in one place',
  description:
    'Saral is a non-custodial wallet that splits your key between your device and 15 independent nodes across 3 clusters. No seed phrase, no single point of failure, and keys that rotate without changing your address.',
  themeColor: '#030806',
};

export const NAV_LINKS = [
  { href: '#network', label: 'Network' },
  { href: '#keys', label: 'Your key' },
  { href: '#how', label: 'How it works' },
  { href: '#security', label: 'Security' },
  { href: '#quantum', label: 'Quantum' },
  { href: '#faq', label: 'FAQ' },
];

export const HERO_STATS = [
  { value: 15, suffix: '', label: 'Saral nodes' },
  { value: 3, suffix: '', label: 'independent clusters' },
  { value: 3, suffix: '-of-5', label: 'threshold per cluster' },
  { value: 10, suffix: '', label: 'parties sign together' },
  { value: 0, suffix: '', label: 'seed phrases' },
];

export const NETWORKS = ['MST Mainnet', 'Ethereum', 'BNB Smart Chain'];
