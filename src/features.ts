// Feature flags (PLAN.md §0). Switch a P1/P2 feature off here if it isn't solid at the freeze.
export const features = {
  // P1
  groupGifting: true,
  deepLinks: true,
  calendar: true,
  reminders: true,
  demoTools: true,
  budgetInsight: true,
  // P2
  linkChecker: true,
  cardTransfer: true,
  shareMeta: true,
  voiceInput: true,
  privacyScreen: true,
  onboarding: true,
  combinedGroupCard: true,
  aiBackgrounds: true, // K4.12: theme-matched pre-made backgrounds (src/lib/cardTheme.ts), not generated images
  teamDashboard: true,
} as const

export type FeatureName = keyof typeof features

export const isEnabled = (name: FeatureName): boolean => features[name]
