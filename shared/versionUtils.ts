export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<number | string>;
}

const SEMVER_REGEX = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(version: string | null | undefined): ParsedSemver | null {
  if (!version || typeof version !== 'string') {
    return null;
  }

  const trimmed = version.trim();
  const match = SEMVER_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const major = Number(match[1]);
  const minor = Number(match[2] ?? '0');
  const patch = Number(match[3] ?? '0');
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch)) {
    return null;
  }

  const prerelease = match[4]
    ? match[4].split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    : [];

  return { major, minor, patch, prerelease };
}

function comparePrereleaseIdentifiers(
  left: Array<number | string>,
  right: Array<number | string>
): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;

  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const a = left[i];
    const b = right[i];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;

    const aIsNum = typeof a === 'number';
    const bIsNum = typeof b === 'number';
    if (aIsNum && bIsNum) {
      return a < b ? -1 : 1;
    }
    if (aIsNum && !bIsNum) return -1;
    if (!aIsNum && bIsNum) return 1;
    return String(a) < String(b) ? -1 : 1;
  }

  return 0;
}

export function compareSemver(a: string, b: string): number {
  const parsedA = parseSemver(a);
  const parsedB = parseSemver(b);
  if (!parsedA || !parsedB) {
    return 0;
  }

  if (parsedA.major !== parsedB.major) {
    return parsedA.major < parsedB.major ? -1 : 1;
  }
  if (parsedA.minor !== parsedB.minor) {
    return parsedA.minor < parsedB.minor ? -1 : 1;
  }
  if (parsedA.patch !== parsedB.patch) {
    return parsedA.patch < parsedB.patch ? -1 : 1;
  }

  return comparePrereleaseIdentifiers(parsedA.prerelease, parsedB.prerelease);
}

export function isVersionBelowMinimum(
  currentVersion: string | null | undefined,
  minSupportedVersion: string | null | undefined
): boolean {
  const current = parseSemver(currentVersion);
  const minimum = parseSemver(minSupportedVersion);
  if (!current || !minimum) {
    return false;
  }
  return compareSemver(currentVersion as string, minSupportedVersion as string) < 0;
}
