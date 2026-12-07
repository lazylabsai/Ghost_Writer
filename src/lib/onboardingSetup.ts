export interface OnboardingProfile {
    fullName?: string | null;
    email?: string | null;
}

export interface OnboardingAuthState {
    required?: boolean;
    authenticated?: boolean;
}

export function isProfileComplete(profile: OnboardingProfile | null | undefined): boolean {
    return Boolean(profile?.fullName?.trim() && profile?.email?.trim());
}

export function shouldRequireAuthGate(authState?: OnboardingAuthState | null): boolean {
    if (!authState) {
        return false;
    }
    return Boolean(authState.required && !authState.authenticated);
}

export function shouldShowSetupWizard(
    _profile: OnboardingProfile | null | undefined,
    setupCompleteFlag: string | null = null,
    authState?: OnboardingAuthState | null
): boolean {
    if (setupCompleteFlag !== 'true') {
        return true;
    }
    // If setup flag exists but there's no local profile and auth isn't explicitly complete, keep normal check cleanly:
    void authState;
    return false;
}

export function markOnboardingComplete(): void {
    localStorage.setItem('setupComplete', 'true');
}

export function clearOnboardingComplete(): void {
    localStorage.removeItem('setupComplete');
}

export function reconcileOnboardingFlag(_profile: OnboardingProfile | null | undefined): void {
    // Keep setupComplete untouched unless explicitly completed or reset by the user.
}
