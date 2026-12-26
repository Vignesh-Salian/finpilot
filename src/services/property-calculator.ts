import {
  PropertyAsset,
  PropertyImprovement,
  PropertyReadModel,
  PropertyStatus,
  PropertyType
} from '../domain/types';
import { ValidationError } from '../domain/errors';
import { diffDays, parseISODate } from './subscription-recurrence';

export const VALID_PROPERTY_TYPES: readonly PropertyType[] = [
  'RESIDENTIAL_APARTMENT',
  'RESIDENTIAL_VILLA',
  'COMMERCIAL_OFFICE',
  'COMMERCIAL_RETAIL',
  'LAND_PLOT',
  'AGRICULTURAL_LAND',
  'REIT'
] as const;

export const VALID_PROPERTY_STATUSES: readonly PropertyStatus[] = [
  'OWNED_SELF_OCCUPIED',
  'OWNED_RENTED_OUT',
  'UNDER_CONSTRUCTION',
  'SOLD'
] as const;

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  RESIDENTIAL_APARTMENT: 'Residential Apartment',
  RESIDENTIAL_VILLA: 'Residential Villa / House',
  COMMERCIAL_OFFICE: 'Commercial Office',
  COMMERCIAL_RETAIL: 'Commercial Retail / Shop',
  LAND_PLOT: 'Plot / Land',
  AGRICULTURAL_LAND: 'Agricultural Land',
  REIT: 'REIT'
};

export function assertValidPropertyType(v: unknown): asserts v is PropertyType {
  if (typeof v !== 'string' || !VALID_PROPERTY_TYPES.includes(v as PropertyType)) {
    throw new ValidationError(
      `Invalid property type '${String(v)}'. Allowed: ${VALID_PROPERTY_TYPES.join(', ')}.`
    );
  }
}

export function assertValidPropertyStatus(v: unknown): asserts v is PropertyStatus {
  if (typeof v !== 'string' || !VALID_PROPERTY_STATUSES.includes(v as PropertyStatus)) {
    throw new ValidationError(
      `Invalid property status '${String(v)}'. Allowed: ${VALID_PROPERTY_STATUSES.join(', ')}.`
    );
  }
}

function getImprovementSequence(id: string): number {
  const match = /(\d+)$/.exec(id);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/**
 * Pure, read-only evaluation of a PropertyAsset and its documented Capital Improvements.
 *
 * Architectural Invariants (per vignesh/property.md):
 * - Total Documented Cost Basis (Book Value) = Base Purchase Price + Stamp Duty & Registration + Sum(Improvements).
 * - FinPilot never invents market valuations: when `currentEstimatedValuePaise === null`,
 *   `hasMarketValuation` is `false`, `effectiveCurrentValuePaise` falls back to Book Value
 *   (so Net Worth doesn't drop an owned property to ₹0), and `unrealizedGainPaise` is `0`.
 * - Unrealized paper gains never trigger realized sales; only `SOLD` properties compute `realizedGainPaise`.
 */
export function evaluatePropertyReadModel(
  property: PropertyAsset,
  improvements: PropertyImprovement[],
  asOfDate: string
): PropertyReadModel {
  parseISODate(property.purchaseDate, 'purchaseDate');
  parseISODate(asOfDate, 'asOfDate');

  const sortedImprovements = [...improvements].sort((a, b) => {
    if (a.expenseDate !== b.expenseDate) return a.expenseDate.localeCompare(b.expenseDate);
    const seqDiff = getImprovementSequence(a.id) - getImprovementSequence(b.id);
    if (seqDiff !== 0) return seqDiff;
    if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
    return a.id.localeCompare(b.id);
  });

  const accumulatedImprovementsPaise = sortedImprovements.reduce(
    (sum, imp) => sum + imp.amountPaise,
    0
  );

  const totalCostBasisPaise =
    property.basePurchasePricePaise +
    property.stampDutyAndRegistrationPaise +
    accumulatedImprovementsPaise;

  const isSold = property.status === 'SOLD';
  const hasMarketValuation = !isSold && property.currentEstimatedValuePaise !== null;
  let isValuationStale = false;
  if (!isSold) {
    if (!hasMarketValuation || !property.valuationDate) {
      isValuationStale = true;
    } else {
      try {
        isValuationStale = diffDays(property.valuationDate, asOfDate) > 365;
      } catch {
        isValuationStale = true;
      }
    }
  }

  const effectiveCurrentValuePaise = isSold
    ? 0
    : (hasMarketValuation ? property.currentEstimatedValuePaise! : totalCostBasisPaise);

  const unrealizedGainPaise =
    !isSold && hasMarketValuation
      ? property.currentEstimatedValuePaise! - totalCostBasisPaise
      : 0;

  const unrealizedGainPercentBps =
    !isSold && hasMarketValuation && totalCostBasisPaise > 0
      ? Math.round((unrealizedGainPaise * 10000) / totalCostBasisPaise)
      : 0;

  let realizedGainPaise: number | null = null;
  if (isSold && property.saleProceedsPaise !== undefined && property.saleProceedsPaise !== null) {
    const saleExpenses = property.saleExpensesPaise || 0;
    realizedGainPaise = property.saleProceedsPaise - saleExpenses - totalCostBasisPaise;
  }

  const endRefDate = isSold && property.saleDate ? property.saleDate : asOfDate;
  const holdingDays = Math.max(0, diffDays(property.purchaseDate, endRefDate));

  const annualRentalIncomePaise =
    property.status === 'OWNED_RENTED_OUT' ? property.monthlyRentalIncomePaise * 12 : 0;

  const grossRentalYieldBps =
    annualRentalIncomePaise > 0 && effectiveCurrentValuePaise > 0
      ? Math.round((annualRentalIncomePaise * 10000) / effectiveCurrentValuePaise)
      : 0;

  return {
    ...property,
    accumulatedImprovementsPaise,
    totalCostBasisPaise,
    hasMarketValuation,
    isValuationStale,
    effectiveCurrentValuePaise,
    unrealizedGainPaise,
    unrealizedGainPercentBps,
    realizedGainPaise,
    holdingDays,
    annualRentalIncomePaise,
    grossRentalYieldBps,
    improvementsCount: sortedImprovements.length,
    improvements: sortedImprovements
  };
}
