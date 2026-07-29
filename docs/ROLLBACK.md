# Windows release rollback

## Before promotion

- Keep the previous signed installer, `latest.yml`, blockmap, release manifest, and SHA-256 checksum file.
- Verify that the previous installer still installs and starts on a clean Windows x64 machine.
- Record the release tag, commit, certificate identity, and acceptance-evidence path.

## Rollback procedure

1. Stop promoting the affected release and mark its GitHub release as withdrawn.
2. Restore the previous signed installer, matching blockmap, and matching `latest.yml` as the current update set. Never mix metadata from different builds.
3. Regenerate and publish checksums for the restored immutable files.
4. Verify the Authenticode signature and checksum after upload.
5. Test update from the affected version to the restored version. If the updater does not permit a version downgrade, publish a new signed patch version containing the previous known-good code.
6. Notify private-beta users with the affected version range, symptoms, workaround, and replacement version.
7. Preserve logs and anonymized failure evidence, then open a tracked incident before resuming promotion.

User data is not deleted during rollback. Schema changes must remain backward compatible; if a future migration cannot be reversed, ship a forward-fix patch rather than modifying an installed database manually.
