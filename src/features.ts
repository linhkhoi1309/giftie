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
  aiBackgrounds: true,
  teamDashboard: true,
} as const

export type FeatureName = keyof typeof features

export const isEnabled = (name: FeatureName): boolean => features[name]
