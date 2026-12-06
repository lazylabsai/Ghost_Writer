export interface OnboardingProfile {
    fullName?: string | null;
    email?: string | null;
}

export function isProfileComplete(profile: OnboardingProfile | null | undefined): boolean {
    return Boolean(profile?.fullName?.trim() && profile?.email?.trim());
}

export function shouldShowSetupWizard(
    _profile: OnboardingProfile | null | undefined,
    setupCompleteFlag: string | null = null
): boolean {
    return setupCompleteFlag !== 'true';
}

export function markOnboardingComplete(): void {
    localStorage.setItem('setupComplete', 'true');
}

export function clearOnboardingComplete(): void {
    localStorage.removeItem('setupComplete');
}

export function reconcileOnboardingFlag(_profile: OnboardingProfile | null | undefined): void {
    // Profile entry is optional; keep setupComplete as explicitly saved by the user.
}
