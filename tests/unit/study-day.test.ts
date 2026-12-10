import { describe, expect, it } from 'vitest';
import {
  addDays,
  getStudyDate,
  isoWeekKey,
  periodRange,
  splitByStudyDay,
  studyDayStart,
} from '../../shared/study-day';
import { withEnv } from '../helpers/env';

// 05:00 IST is 23:30 UTC the day before
const BOUNDARY = new Date('2026-05-05T23:30:00.000Z');

describe('study day (05:00 IST)', () => {
  it('rolls over at 05:00 IST', () => {
    expect(getStudyDate(new Date(BOUNDARY.getTime() - 1000))).toBe(
      '2026-05-05',
    );
    expect(getStudyDate(BOUNDARY)).toBe('2026-05-06');
  });

  it('does not depend on the machine timezone', async () => {
    for (const TZ of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo']) {
      await withEnv({ TZ }, () => {
        expect(getStudyDate(BOUNDARY)).toBe('2026-05-06');
        expect(studyDayStart('2026-05-06')).toEqual(BOUNDARY);
      });
    }
  });

  it('builds ISO week keys across a year boundary', () => {
    expect(isoWeekKey('2026-12-31')).toBe('2026-W53');
    expect(isoWeekKey('2027-01-03')).toBe('2026-W53');
    expect(isoWeekKey('2027-01-04')).toBe('2027-W01');
  });

  it('gives Monday-based weeks and calendar months', () => {
    expect(periodRange('weekly', '2026-05-10')).toEqual({
      from: '2026-05-04',
      to: '2026-05-11',
    });
    expect(periodRange('monthly', '2026-12-31')).toEqual({
      from: '2026-12-01',
      to: '2027-01-01',
    });
    expect(periodRange('monthly', '2026-02-01')).toEqual({
      from: '2026-02-01',
      to: '2026-03-01',
    });
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('splits a session that crosses the reset', () => {
    const start = new Date(BOUNDARY.getTime() - 10 * 60_000);
    const end = new Date(BOUNDARY.getTime() + 5 * 60_000);
    expect(splitByStudyDay(start, end)).toEqual([
      { studyDate: '2026-05-05', seconds: 600 },
      { studyDate: '2026-05-06', seconds: 300 },
    ]);
  });

  it('never loses a second to rounding when splitting', () => {
    const start = new Date(BOUNDARY.getTime() - 1500);
    const end = new Date(BOUNDARY.getTime() + 1500);
    const total = splitByStudyDay(start, end).reduce(
      (sum, p) => sum + p.seconds,
      0,
    );
    expect(total).toBe(3);
  });
});
