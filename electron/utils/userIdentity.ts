export interface UserProfileInput {
  fullName?: string;
  preferredName?: string;
  email?: string;
  currentRole?: string;
  company?: string;
  targetRole?: string;
}

export interface NormalizedUserProfile {
  fullName: string;
  preferredName: string;
  email: string;
  normalizedEmail: string;
  currentRole: string;
  company: string;
  targetRole: string;
}

export function normalizeEmail(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function normalizeUserProfile(profile: UserProfileInput): { success: true; profile: NormalizedUserProfile } | { success: false; error: string } {
  const fullName = (profile.fullName || '').trim();
  const normalizedEmail = normalizeEmail(profile.email);

  if (!fullName) {
    return { success: false, error: 'Full name is required.' };
  }

  if (!normalizedEmail) {
    return { success: false, error: 'Email is required.' };
  }

  if (!isValidEmail(normalizedEmail)) {
    return { success: false, error: 'Enter a valid email address.' };
  }

  return {
    success: true,
    profile: {
      fullName,
      preferredName: (profile.preferredName || '').trim(),
      email: normalizedEmail,
      normalizedEmail,
      currentRole: (profile.currentRole || '').trim(),
      company: (profile.company || '').trim(),
      targetRole: (profile.targetRole || '').trim(),
    },
  };
}
