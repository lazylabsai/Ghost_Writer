export interface OnboardingProfile {
    fullName?: string | null;
    email?: string | null;
}

export function isProfileComplete(profile: OnboardingProfile | null | undefined): boolean {
    return Boolean(profile?.fullName?.trim() && profile?.email?.trim());
}

export function shouldShowSetupWizard(
    profile: OnboardingProfile | null | undefined,
    setupCompleteFlag: string | null = null
): boolean {
    if (!isProfileComplete(profile)) {
        return true;
    }

    return setupCompleteFlag !== 'true';
}

export function markOnboardingComplete(): void {
    localStorage.setItem('setupComplete', 'true');
}

export function clearOnboardingComplete(): void {
    localStorage.removeItem('setupComplete');
}

export function reconcileOnboardingFlag(profile: OnboardingProfile | null | undefined): void {
    if (!isProfileComplete(profile)) {
        clearOnboardingComplete();
    }
}
