import { describe, expect, it } from 'vitest';
import {
  EXPECTED_PROJECT_ID,
  classifyRestrictionStatus,
  parseMigrationArgs,
  verifyTargetProject
} from '../scripts/backfill-restriction-statuses.mjs';

describe('restriction_statuses migration helpers', () => {
  it('defaults to dry-run and requires explicit --apply for writes', () => {
    expect(parseMigrationArgs([])).toEqual({ apply: false });
    expect(parseMigrationArgs(['--dry-run'])).toEqual({ apply: false });
    expect(parseMigrationArgs(['--apply'])).toEqual({ apply: true });
    expect(() => parseMigrationArgs(['--force'])).toThrow(/Unknown argument/);
  });

  it('refuses to run against any project other than gamemarket-72f54', () => {
    expect(verifyTargetProject({ projectId: EXPECTED_PROJECT_ID, firestoreDatabaseId: '(default)' })).toEqual({
      projectId: 'gamemarket-72f54',
      databaseId: '(default)'
    });
    expect(() => verifyTargetProject({ projectId: 'gen-lang-client-0739137370' })).toThrow(/Refusing to run/);
    expect(() => verifyTargetProject({ projectId: 'other-project' })).toThrow(/Refusing to run/);
    expect(() =>
      verifyTargetProject(
        { projectId: EXPECTED_PROJECT_ID },
        { project_id: 'other-project' }
      )
    ).toThrow(/GOOGLE_APPLICATION_CREDENTIALS/);
  });

  it('classifies missing, valid, and repair-needed restriction_statuses documents accurately', () => {
    expect(classifyRestrictionStatus(undefined)).toBe('missing');
    expect(classifyRestrictionStatus(null)).toBe('missing');
    expect(classifyRestrictionStatus({ restricted: true, updatedAt: { seconds: 1 } })).toBe('correct');
    expect(classifyRestrictionStatus({ restricted: false, updatedAt: { seconds: 1 } })).toBe('repair');
    expect(classifyRestrictionStatus({ restricted: true })).toBe('repair');
    expect(classifyRestrictionStatus({ restricted: true, updatedAt: { seconds: 1 }, reason: 'Leaked' })).toBe('repair');
    expect(classifyRestrictionStatus({ restricted: true, updatedAt: { seconds: 1 }, restrictedBy: 'admin1' })).toBe('repair');
  });
});
