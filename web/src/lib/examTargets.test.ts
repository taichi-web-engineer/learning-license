import { describe, expect, it } from 'vitest';
import { extractExamTargets, getExamTargets } from './examTargets';

describe('examTargets (profile.yaml milestones)', () => {
  it('injects valid gakka and ginou target dates from profile.yaml via Vite define', () => {
    const targets = getExamTargets();
    expect(targets.gakka).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(targets.ginou).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(targets.gakka < targets.ginou).toBe(true);
  });

  it('extracts gakka and ginou dates under their respective keys without swapping', () => {
    expect(
      extractExamTargets({
        target_exam: {
          milestones: {
            gakka_cbt_target_date: '2027-05-01',
            ginou_exam_date: '2027-07-18',
          },
        },
      }),
    ).toEqual({
      gakka: '2027-05-01',
      ginou: '2027-07-18',
    });
  });

  it('rejects non-existent calendar dates that match YYYY-MM-DD', () => {
    expect(() =>
      extractExamTargets({
        target_exam: {
          milestones: {
            gakka_cbt_target_date: '2027-02-30',
            ginou_exam_date: '2027-07-17',
          },
        },
      }),
    ).toThrow(/gakka_cbt_target_date must be a valid YYYY-MM-DD date string/);

    expect(() =>
      extractExamTargets({
        target_exam: {
          milestones: {
            gakka_cbt_target_date: '2027-04-25',
            ginou_exam_date: '2027-06-31',
          },
        },
      }),
    ).toThrow(/ginou_exam_date must be a valid YYYY-MM-DD date string/);
  });

  it('rejects missing or non-mapping milestones', () => {
    expect(() =>
      extractExamTargets({
        target_exam: {
          milestones: ['2027-04-25', '2027-07-17'],
        },
      }),
    ).toThrow(/target_exam\.milestones must be a mapping/);

    expect(() => extractExamTargets(null)).toThrow(
      /target_exam\.milestones must be a mapping/,
    );
  });
});
