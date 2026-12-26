import { SubscriptionFrequency, SubscriptionStatus } from '../domain/types';
import { ValidationError } from '../domain/errors';

export const VALID_SUBSCRIPTION_FREQUENCIES: readonly SubscriptionFrequency[] = [
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY'
] as const;

export const VALID_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'ACTIVE',
  'PAUSED',
  'CANCELLED'
] as const;

export interface ParsedISODate {
  year: number;
  month: number; // 1-12
  day: number;   // 1-31
}

export interface RecurrenceScheduleInput {
  startDate: string;
  frequency: SubscriptionFrequency;
  endDate?: string | null;
  resumeDate?: string | null;
  status?: SubscriptionStatus;
}

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      throw new ValidationError(`Invalid calendar month: ${month}`);
  }
}

export function parseISODate(dateStr: string, fieldName = 'date'): ParsedISODate {
  if (typeof dateStr !== 'string') {
    throw new ValidationError(`Invalid ${fieldName}: expected ISO YYYY-MM-DD string.`);
  }
  const match = ISO_DATE_REGEX.exec(dateStr);
  if (!match) {
    throw new ValidationError(`Invalid ${fieldName} '${dateStr}': expected ISO YYYY-MM-DD format.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    throw new ValidationError(`Invalid ${fieldName} '${dateStr}': month must be between 01 and 12.`);
  }

  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new ValidationError(
      `Invalid ${fieldName} '${dateStr}': day ${day} does not exist in ${match[1]}-${match[2]}.`
    );
  }

  return { year, month, day };
}

export function isValidISODate(dateStr: string): boolean {
  try {
    parseISODate(dateStr);
    return true;
  } catch {
    return false;
  }
}

export function formatISODate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function assertValidFrequency(frequency: unknown): asserts frequency is SubscriptionFrequency {
  if (
    typeof frequency !== 'string' ||
    !VALID_SUBSCRIPTION_FREQUENCIES.includes(frequency as SubscriptionFrequency)
  ) {
    throw new ValidationError(
      `Invalid subscription frequency '${String(frequency)}'. Allowed: ${VALID_SUBSCRIPTION_FREQUENCIES.join(', ')}.`
    );
  }
}

export function assertValidStatus(status: unknown): asserts status is SubscriptionStatus {
  if (
    typeof status !== 'string' ||
    !VALID_SUBSCRIPTION_STATUSES.includes(status as SubscriptionStatus)
  ) {
    throw new ValidationError(
      `Invalid subscription status '${String(status)}'. Allowed: ${VALID_SUBSCRIPTION_STATUSES.join(', ')}.`
    );
  }
}

export function diffDays(fromDate: string, toDate: string): number {
  const from = parseISODate(fromDate, 'fromDate');
  const to = parseISODate(toDate, 'toDate');
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

export function addDays(dateStr: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new ValidationError(`Days offset must be an integer, received: ${days}`);
  }
  const { year, month, day } = parseISODate(dateStr);
  const target = new Date(Date.UTC(year, month - 1, day + days));
  return formatISODate(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate());
}

/**
 * Adds a whole number of months to an anchor (year, month, day) date, clamping
 * the day-of-month to the target month's maximum valid day.
 *
 * Example:
 * - Anchor 2026-01-31 + 1 month  -> 2026-02-28
 * - Anchor 2026-01-31 + 2 months -> 2026-03-31 (anchored, no permanent drift)
 * - Anchor 2024-02-29 + 12 months -> 2025-02-28
 * - Anchor 2024-02-29 + 48 months -> 2028-02-29
 */
export function addMonthsClamped(
  anchorYear: number,
  anchorMonth: number,
  anchorDay: number,
  monthsToAdd: number
): string {
  if (!Number.isInteger(monthsToAdd)) {
    throw new ValidationError(`Months offset must be an integer, received: ${monthsToAdd}`);
  }
  const zeroBasedMonth = (anchorMonth - 1) + monthsToAdd;
  const targetYear = anchorYear + Math.floor(zeroBasedMonth / 12);
  const targetMonth = (((zeroBasedMonth % 12) + 12) % 12) + 1;
  const clampedDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
  return formatISODate(targetYear, targetMonth, clampedDay);
}

/**
 * Computes the deterministic k-th occurrence (0-indexed) starting from startDate.
 */
export function computeOccurrenceAtStep(
  startDate: string,
  frequency: SubscriptionFrequency,
  step: number
): string {
  assertValidFrequency(frequency);
  if (!Number.isInteger(step) || step < 0) {
    throw new ValidationError(`Recurrence step must be a non-negative integer, received: ${step}`);
  }
  const anchor = parseISODate(startDate, 'startDate');
  if (step === 0) {
    return formatISODate(anchor.year, anchor.month, anchor.day);
  }

  switch (frequency) {
    case 'WEEKLY':
      return addDays(startDate, step * 7);
    case 'MONTHLY':
      return addMonthsClamped(anchor.year, anchor.month, anchor.day, step);
    case 'QUARTERLY':
      return addMonthsClamped(anchor.year, anchor.month, anchor.day, step * 3);
    case 'YEARLY':
      return addMonthsClamped(anchor.year, anchor.month, anchor.day, step * 12);
  }
}

/**
 * Finds the smallest non-negative recurrence step whose occurrence date is >= targetDate.
 */
function findFirstStepOnOrAfter(
  startDate: string,
  frequency: SubscriptionFrequency,
  targetDate: string
): number {
  if (startDate >= targetDate) {
    return 0;
  }

  if (frequency === 'WEEKLY') {
    const days = diffDays(startDate, targetDate);
    return Math.ceil(days / 7);
  }

  const start = parseISODate(startDate, 'startDate');
  const target = parseISODate(targetDate, 'asOfDate');
  const monthsDiff = (target.year - start.year) * 12 + (target.month - start.month);
  const stride = frequency === 'MONTHLY' ? 1 : frequency === 'QUARTERLY' ? 3 : 12;

  let step = Math.max(0, Math.floor(monthsDiff / stride));
  while (computeOccurrenceAtStep(startDate, frequency, step) < targetDate) {
    step++;
  }
  while (step > 0 && computeOccurrenceAtStep(startDate, frequency, step - 1) >= targetDate) {
    step--;
  }
  return step;
}

/**
 * Derives the next scheduled payment date on or after `asOfDate`.
 *
 * Rules:
 * - CANCELLED subscriptions have no next payment (returns null).
 * - PAUSED subscriptions with no resumeDate stay indefinitely paused (returns null).
 * - If resumeDate is set (on ACTIVE skip or scheduled PAUSED resume), any occurrence strictly
 *   before resumeDate is skipped while preserving the original startDate anchor day.
 * - If endDate is set and the next occurrence exceeds endDate, returns null.
 * - Deterministic anchor-clamped month-end policy prevents date drift.
 */
export function computeNextPaymentDate(
  schedule: RecurrenceScheduleInput,
  asOfDate: string
): string | null {
  assertValidFrequency(schedule.frequency);
  parseISODate(schedule.startDate, 'startDate');
  parseISODate(asOfDate, 'asOfDate');

  if (schedule.resumeDate !== undefined && schedule.resumeDate !== null) {
    parseISODate(schedule.resumeDate, 'resumeDate');
  }

  if (schedule.status !== undefined) {
    assertValidStatus(schedule.status);
    if (schedule.status === 'CANCELLED') {
      return null;
    }
    if (schedule.status === 'PAUSED' && !schedule.resumeDate) {
      return null;
    }
  }

  const effectiveFrom =
    schedule.resumeDate && schedule.resumeDate > asOfDate ? schedule.resumeDate : asOfDate;

  if (schedule.endDate !== undefined && schedule.endDate !== null) {
    parseISODate(schedule.endDate, 'endDate');
    if (schedule.endDate < schedule.startDate) {
      return null;
    }
    if (effectiveFrom > schedule.endDate) {
      return null;
    }
  }

  const step = findFirstStepOnOrAfter(schedule.startDate, schedule.frequency, effectiveFrom);
  const nextDate = computeOccurrenceAtStep(schedule.startDate, schedule.frequency, step);

  if (schedule.endDate !== undefined && schedule.endDate !== null && nextDate > schedule.endDate) {
    return null;
  }

  return nextDate;
}

/**
 * Computes the resumeDate that skips the current next payment cycle while preserving
 * the original startDate anchor day (e.g. Jan 31 anchor -> skips Feb 28 -> resumes Mar 31).
 */
export function computeNextCycleResumeDate(
  schedule: RecurrenceScheduleInput,
  asOfDate: string
): string | null {
  const currentNext = computeNextPaymentDate(schedule, asOfDate);
  if (!currentNext) {
    return null;
  }
  const currentStep = findFirstStepOnOrAfter(schedule.startDate, schedule.frequency, currentNext);
  return computeOccurrenceAtStep(schedule.startDate, schedule.frequency, currentStep + 1);
}

/**
 * Generates all deterministic payment due dates falling within [fromDate, fromDate + windowDays] inclusive.
 * Respects subscription status (ACTIVE, or PAUSED with resumeDate), optional resumeDate, and optional endDate.
 */
export function generateOccurrencesInWindow(
  schedule: RecurrenceScheduleInput,
  fromDate: string,
  windowDays: number
): string[] {
  assertValidFrequency(schedule.frequency);
  parseISODate(schedule.startDate, 'startDate');
  parseISODate(fromDate, 'fromDate');

  if (!Number.isInteger(windowDays) || windowDays < 0) {
    throw new ValidationError(`windowDays must be a non-negative integer, received: ${windowDays}`);
  }

  if (schedule.resumeDate !== undefined && schedule.resumeDate !== null) {
    parseISODate(schedule.resumeDate, 'resumeDate');
  }

  if (schedule.status !== undefined) {
    assertValidStatus(schedule.status);
    if (schedule.status === 'CANCELLED') {
      return [];
    }
    if (schedule.status === 'PAUSED' && !schedule.resumeDate) {
      return [];
    }
  }

  const windowEnd = addDays(fromDate, windowDays);
  let effectiveEnd = windowEnd;

  if (schedule.endDate !== undefined && schedule.endDate !== null) {
    parseISODate(schedule.endDate, 'endDate');
    if (schedule.endDate < schedule.startDate || schedule.endDate < fromDate) {
      return [];
    }
    if (schedule.endDate < effectiveEnd) {
      effectiveEnd = schedule.endDate;
    }
  }

  const effectiveStart =
    schedule.resumeDate && schedule.resumeDate > fromDate ? schedule.resumeDate : fromDate;

  if (schedule.startDate > effectiveEnd || effectiveStart > effectiveEnd) {
    return [];
  }

  const occurrences: string[] = [];
  let step = findFirstStepOnOrAfter(schedule.startDate, schedule.frequency, effectiveStart);

  while (true) {
    const occ = computeOccurrenceAtStep(schedule.startDate, schedule.frequency, step);
    if (occ > effectiveEnd) {
      break;
    }
    occurrences.push(occ);
    step++;
  }

  return occurrences;
}
