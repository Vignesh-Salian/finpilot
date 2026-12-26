import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  isLeapYear,
  daysInMonth,
  parseISODate,
  isValidISODate,
  diffDays,
  addDays,
  addMonthsClamped,
  computeOccurrenceAtStep,
  computeNextPaymentDate,
  computeNextCycleResumeDate,
  generateOccurrencesInWindow
} from '../src/services/subscription-recurrence';
import { ValidationError } from '../src/domain/errors';

describe('Subscription Recurrence Engine (M4 Slice 2)', () => {
  describe('Calendar & Date Validation', () => {
    it('identifies leap years accurately including century rules', () => {
      assert.strictEqual(isLeapYear(2024), true);
      assert.strictEqual(isLeapYear(2025), false);
      assert.strictEqual(isLeapYear(2026), false);
      assert.strictEqual(isLeapYear(2000), true);
      assert.strictEqual(isLeapYear(1900), false);
    });

    it('returns exact daysInMonth for leap and non-leap years', () => {
      assert.strictEqual(daysInMonth(2024, 2), 29);
      assert.strictEqual(daysInMonth(2026, 2), 28);
      assert.strictEqual(daysInMonth(2026, 4), 30);
      assert.strictEqual(daysInMonth(2026, 1), 31);
    });

    it('parses valid ISO dates and rejects invalid calendar dates and formats', () => {
      assert.deepStrictEqual(parseISODate('2026-10-15'), { year: 2026, month: 10, day: 15 });
      assert.strictEqual(isValidISODate('2024-02-29'), true);

      // Invalid calendar dates
      assert.strictEqual(isValidISODate('2026-02-29'), false);
      assert.strictEqual(isValidISODate('2026-02-30'), false);
      assert.strictEqual(isValidISODate('2026-04-31'), false);
      assert.strictEqual(isValidISODate('2026-13-01'), false);
      assert.strictEqual(isValidISODate('2026-00-10'), false);
      assert.strictEqual(isValidISODate('2026-10-00'), false);

      // Invalid formats
      assert.strictEqual(isValidISODate('15-10-2026'), false);
      assert.strictEqual(isValidISODate('2026/10/15'), false);
      assert.strictEqual(isValidISODate('2026-10-15T00:00:00Z'), false);
      assert.strictEqual(isValidISODate('not-a-date'), false);

      assert.throws(() => parseISODate('2026-02-30', 'startDate'), ValidationError);
    });

    it('computes exact diffDays and addDays across month and leap-year boundaries', () => {
      assert.strictEqual(diffDays('2026-10-01', '2026-10-15'), 14);
      assert.strictEqual(diffDays('2026-10-15', '2026-10-15'), 0);
      assert.strictEqual(diffDays('2026-10-15', '2026-10-01'), -14);
      assert.strictEqual(diffDays('2024-02-28', '2024-03-01'), 2);
      assert.strictEqual(diffDays('2026-02-28', '2026-03-01'), 1);

      assert.strictEqual(addDays('2024-02-28', 1), '2024-02-29');
      assert.strictEqual(addDays('2026-02-28', 1), '2026-03-01');
      assert.strictEqual(addDays('2026-12-30', 5), '2027-01-04');
    });
  });

  describe('Recurrence Stepping & Month-End Policy', () => {
    it('handles WEEKLY recurrence cleanly (+7 days per step)', () => {
      assert.strictEqual(computeOccurrenceAtStep('2026-01-01', 'WEEKLY', 0), '2026-01-01');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-01', 'WEEKLY', 1), '2026-01-08');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-01', 'WEEKLY', 4), '2026-01-29');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-01', 'WEEKLY', 5), '2026-02-05');
    });

    it('handles MONTHLY recurrence with anchor-clamped month-end policy (no permanent drift)', () => {
      // Jan 31 anchor in non-leap year 2026
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'MONTHLY', 0), '2026-01-31');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'MONTHLY', 1), '2026-02-28');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'MONTHLY', 2), '2026-03-31');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'MONTHLY', 3), '2026-04-30');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'MONTHLY', 4), '2026-05-31');

      // Jan 31 anchor in leap year 2024
      assert.strictEqual(computeOccurrenceAtStep('2024-01-31', 'MONTHLY', 1), '2024-02-29');
      assert.strictEqual(computeOccurrenceAtStep('2024-01-31', 'MONTHLY', 2), '2024-03-31');
    });

    it('handles QUARTERLY recurrence with month-end clamping', () => {
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'QUARTERLY', 0), '2026-01-31');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'QUARTERLY', 1), '2026-04-30');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'QUARTERLY', 2), '2026-07-31');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'QUARTERLY', 3), '2026-10-31');
      assert.strictEqual(computeOccurrenceAtStep('2026-01-31', 'QUARTERLY', 4), '2027-01-31');
    });

    it('handles YEARLY recurrence including Feb 29 leap-year clamping and restoration', () => {
      assert.strictEqual(computeOccurrenceAtStep('2024-02-29', 'YEARLY', 0), '2024-02-29');
      assert.strictEqual(computeOccurrenceAtStep('2024-02-29', 'YEARLY', 1), '2025-02-28');
      assert.strictEqual(computeOccurrenceAtStep('2024-02-29', 'YEARLY', 2), '2026-02-28');
      assert.strictEqual(computeOccurrenceAtStep('2024-02-29', 'YEARLY', 3), '2027-02-28');
      assert.strictEqual(computeOccurrenceAtStep('2024-02-29', 'YEARLY', 4), '2028-02-29');
    });

    it('addMonthsClamped handles year boundaries cleanly', () => {
      assert.strictEqual(addMonthsClamped(2026, 11, 30, 3), '2027-02-28');
      assert.strictEqual(addMonthsClamped(2026, 12, 15, 1), '2027-01-15');
    });

    it('rejects invalid frequency with ValidationError', () => {
      assert.throws(
        () => computeOccurrenceAtStep('2026-01-01', 'DAILY' as any, 1),
        ValidationError
      );
    });
  });

  describe('computeNextPaymentDate', () => {
    it('returns startDate when asOfDate is before or equal to startDate', () => {
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-10-15', frequency: 'MONTHLY', status: 'ACTIVE' }, '2026-10-01'),
        '2026-10-15'
      );
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-10-15', frequency: 'MONTHLY', status: 'ACTIVE' }, '2026-10-15'),
        '2026-10-15'
      );
    });

    it('computes exact next monthly, quarterly, yearly, and weekly payment dates', () => {
      // Monthly past startDate
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-01-15', frequency: 'MONTHLY', status: 'ACTIVE' }, '2026-10-16'),
        '2026-11-15'
      );
      // Monthly on Jan 31 anchor queried on Feb 28
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-01-31', frequency: 'MONTHLY', status: 'ACTIVE' }, '2026-02-28'),
        '2026-02-28'
      );
      // Monthly on Jan 31 anchor queried on Mar 01 -> Mar 31 (restored anchor)
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-01-31', frequency: 'MONTHLY', status: 'ACTIVE' }, '2026-03-01'),
        '2026-03-31'
      );
      // Quarterly
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-01-10', frequency: 'QUARTERLY', status: 'ACTIVE' }, '2026-05-01'),
        '2026-07-10'
      );
      // Yearly
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2024-02-29', frequency: 'YEARLY', status: 'ACTIVE' }, '2025-03-01'),
        '2026-02-28'
      );
      // Weekly
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-10-01', frequency: 'WEEKLY', status: 'ACTIVE' }, '2026-10-10'),
        '2026-10-15'
      );
    });

    it('returns null for PAUSED and CANCELLED subscriptions', () => {
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-01-15', frequency: 'MONTHLY', status: 'PAUSED' }, '2026-10-01'),
        null
      );
      assert.strictEqual(
        computeNextPaymentDate({ startDate: '2026-01-15', frequency: 'MONTHLY', status: 'CANCELLED' }, '2026-10-01'),
        null
      );
    });

    it('respects endDate boundary accurately', () => {
      // Exact endDate match -> allowed
      assert.strictEqual(
        computeNextPaymentDate(
          { startDate: '2026-01-15', frequency: 'MONTHLY', endDate: '2026-10-15', status: 'ACTIVE' },
          '2026-10-15'
        ),
        '2026-10-15'
      );
      // One day past endDate -> null
      assert.strictEqual(
        computeNextPaymentDate(
          { startDate: '2026-01-15', frequency: 'MONTHLY', endDate: '2026-10-15', status: 'ACTIVE' },
          '2026-10-16'
        ),
        null
      );
      // Next scheduled occurrence exceeds endDate -> null
      assert.strictEqual(
        computeNextPaymentDate(
          { startDate: '2026-01-15', frequency: 'MONTHLY', endDate: '2026-10-10', status: 'ACTIVE' },
          '2026-09-20'
        ),
        null
      );
    });
  });

  describe('generateOccurrencesInWindow', () => {
    it('generates multiple weekly occurrences inside a 30-day window', () => {
      const occs = generateOccurrencesInWindow(
        { startDate: '2026-10-01', frequency: 'WEEKLY', status: 'ACTIVE' },
        '2026-10-01',
        30
      );
      assert.deepStrictEqual(occs, [
        '2026-10-01',
        '2026-10-08',
        '2026-10-15',
        '2026-10-22',
        '2026-10-29'
      ]);
    });

    it('truncates occurrences cleanly at endDate', () => {
      const occs = generateOccurrencesInWindow(
        { startDate: '2026-10-01', frequency: 'WEEKLY', endDate: '2026-10-16', status: 'ACTIVE' },
        '2026-10-01',
        30
      );
      assert.deepStrictEqual(occs, ['2026-10-01', '2026-10-08', '2026-10-15']);
    });

    it('supports windowDays = 0 for same-day due check', () => {
      assert.deepStrictEqual(
        generateOccurrencesInWindow(
          { startDate: '2026-01-15', frequency: 'MONTHLY', status: 'ACTIVE' },
          '2026-10-15',
          0
        ),
        ['2026-10-15']
      );
      assert.deepStrictEqual(
        generateOccurrencesInWindow(
          { startDate: '2026-01-15', frequency: 'MONTHLY', status: 'ACTIVE' },
          '2026-10-14',
          0
        ),
        []
      );
    });

    it('returns empty array for PAUSED or CANCELLED subscriptions', () => {
      assert.deepStrictEqual(
        generateOccurrencesInWindow(
          { startDate: '2026-10-01', frequency: 'MONTHLY', status: 'PAUSED' },
          '2026-10-01',
          60
        ),
        []
      );
      assert.deepStrictEqual(
        generateOccurrencesInWindow(
          { startDate: '2026-10-01', frequency: 'MONTHLY', status: 'CANCELLED' },
          '2026-10-01',
          60
        ),
        []
      );
    });

    it('rejects negative or non-integer windowDays', () => {
      assert.throws(
        () =>
          generateOccurrencesInWindow(
            { startDate: '2026-10-01', frequency: 'MONTHLY', status: 'ACTIVE' },
            '2026-10-01',
            -1
          ),
        ValidationError
      );
      assert.throws(
        () =>
          generateOccurrencesInWindow(
            { startDate: '2026-10-01', frequency: 'MONTHLY', status: 'ACTIVE' },
            '2026-10-01',
            15.5
          ),
        ValidationError
      );
    });
  });

  describe('Skip-Cycle & resumeDate Anchor Preservation', () => {
    it('skips Feb on a Jan 31 monthly anchor without losing the 31st anchor day (Mar 31, not Mar 28)', () => {
      const schedule = { startDate: '2026-01-31', frequency: 'MONTHLY' as const, status: 'ACTIVE' as const };
      assert.strictEqual(computeNextPaymentDate(schedule, '2026-02-01'), '2026-02-28');

      const resumeDate = computeNextCycleResumeDate(schedule, '2026-02-01');
      assert.strictEqual(resumeDate, '2026-03-31');

      const skippedSchedule = { ...schedule, resumeDate };
      // Before Mar 31, nextPaymentDate jumps straight to Mar 31 (Feb 28 skipped)
      assert.strictEqual(computeNextPaymentDate(skippedSchedule, '2026-02-01'), '2026-03-31');
      assert.deepStrictEqual(generateOccurrencesInWindow(skippedSchedule, '2026-02-01', 30), []);

      // Once Mar 31 falls inside the 30-day window (e.g. from Mar 5), it appears on Mar 31
      assert.deepStrictEqual(generateOccurrencesInWindow(skippedSchedule, '2026-03-05', 30), ['2026-03-31']);

      // Subsequent months continue anchored to the 31st: Mar 31 -> Apr 30 -> May 31
      assert.deepStrictEqual(generateOccurrencesInWindow(skippedSchedule, '2026-03-01', 95), [
        '2026-03-31',
        '2026-04-30',
        '2026-05-31'
      ]);
    });

    it('projects PAUSED with resumeDate once inside window, while indefinite PAUSED and CANCELLED stay excluded', () => {
      assert.strictEqual(
        computeNextPaymentDate(
          { startDate: '2026-01-31', frequency: 'MONTHLY', status: 'PAUSED', resumeDate: '2026-03-01' },
          '2026-02-01'
        ),
        '2026-03-31'
      );
      assert.deepStrictEqual(
        generateOccurrencesInWindow(
          { startDate: '2026-01-31', frequency: 'MONTHLY', status: 'PAUSED', resumeDate: '2026-03-01' },
          '2026-03-10',
          30
        ),
        ['2026-03-31']
      );
      assert.strictEqual(
        computeNextPaymentDate(
          { startDate: '2026-01-31', frequency: 'MONTHLY', status: 'PAUSED', resumeDate: null },
          '2026-02-01'
        ),
        null
      );
      assert.strictEqual(
        computeNextPaymentDate(
          { startDate: '2026-01-31', frequency: 'MONTHLY', status: 'CANCELLED', resumeDate: '2026-03-01' },
          '2026-02-01'
        ),
        null
      );
    });
  });
});
