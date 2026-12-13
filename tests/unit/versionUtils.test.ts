import { describe, expect, it } from 'vitest';
import { compareSemver, isVersionBelowMinimum, parseSemver } from '../../shared/versionUtils';
import { APP_VERSION } from '../../src/lib/appVersion';
import packageJson from '../../package.json';
import launchConfig from '../../config/launch-config.json';

describe('versionUtils', () => {
  it('keeps APP_VERSION and launch-config aligned with package.json', () => {
    expect(APP_VERSION).toBe(packageJson.version);
    expect(launchConfig.version).toBe(packageJson.version);
  });

  it('parses standard, prefixed, and prerelease semver strings', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseSemver('v2.0.1-beta.4')).toEqual({
      major: 2,
      minor: 0,
      patch: 1,
      prerelease: ['beta', 4],
    });
    expect(parseSemver('')).toBeNull();
    expect(parseSemver('invalid')).toBeNull();
  });

  it('orders versions and prereleases accurately', () => {
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('1.1.0-beta.1', '1.1.0')).toBe(-1);
    expect(compareSemver('1.1.0-beta.2', '1.1.0-beta.1')).toBe(1);
  });

  it('checks minimum supported version safely', () => {
    expect(isVersionBelowMinimum('1.0.0', '1.0.0')).toBe(false);
    expect(isVersionBelowMinimum('1.0.0', '1.0.1')).toBe(true);
    expect(isVersionBelowMinimum('1.2.0', '1.1.5')).toBe(false);
    expect(isVersionBelowMinimum('1.0.0', 'not-a-version')).toBe(false);
  });
});
