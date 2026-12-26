import {
  InvestmentAssetClass,
  InvestmentInstrument,
  InvestmentSubCategory,
  InvestmentTrade,
  InvestmentTradeType,
  IpoApplication,
  IpoApplicationReadModel,
  IpoApplicationStatus,
  RealizedTradeMatch,
  TradeLotView
} from '../domain/types';
import { ValidationError } from '../domain/errors';
import { diffDays, parseISODate } from './subscription-recurrence';

export const QUANTITY_SCALE = 10_000; // 0.0001 unit resolution for exact fractional MF / Gold FIFO math

export const VALID_ASSET_CLASSES: readonly InvestmentAssetClass[] = [
  'EQUITY_STOCK',
  'MUTUAL_FUND',
  'ETF',
  'GOV_BOND',
  'CORP_BOND',
  'SGB',
  'GOLD_DIGITAL',
  'GOLD_PHYSICAL'
] as const;

export const VALID_SUB_CATEGORIES: readonly InvestmentSubCategory[] = [
  'LARGE_CAP',
  'MID_CAP',
  'SMALL_CAP',
  'FLEXI_CAP',
  'INDEX',
  'LIQUID',
  'DEBT',
  'GOLD',
  'OTHER'
] as const;

export const VALID_TRADE_TYPES: readonly InvestmentTradeType[] = ['BUY', 'SELL'] as const;

export const VALID_IPO_STATUSES: readonly IpoApplicationStatus[] = [
  'APPLIED',
  'ALLOTTED',
  'PARTIALLY_ALLOTTED',
  'NOT_ALLOTTED_REFUNDED'
] as const;

export const ASSET_CLASS_LABELS: Record<InvestmentAssetClass, string> = {
  EQUITY_STOCK: 'Equities / Stocks',
  MUTUAL_FUND: 'Mutual Funds',
  ETF: 'ETFs',
  GOV_BOND: 'Govt Bonds / G-Secs',
  CORP_BOND: 'Corporate Bonds',
  SGB: 'Sovereign Gold Bonds',
  GOLD_DIGITAL: 'Digital Gold',
  GOLD_PHYSICAL: 'Physical Gold'
};

export function assertValidAssetClass(v: unknown): asserts v is InvestmentAssetClass {
  if (typeof v !== 'string' || !VALID_ASSET_CLASSES.includes(v as InvestmentAssetClass)) {
    throw new ValidationError(
      `Invalid assetClass '${String(v)}'. Allowed: ${VALID_ASSET_CLASSES.join(', ')}.`
    );
  }
}

export function assertValidSubCategory(v: unknown): asserts v is InvestmentSubCategory {
  if (typeof v !== 'string' || !VALID_SUB_CATEGORIES.includes(v as InvestmentSubCategory)) {
    throw new ValidationError(
      `Invalid subCategory '${String(v)}'. Allowed: ${VALID_SUB_CATEGORIES.join(', ')}.`
    );
  }
}

export function assertValidTradeType(v: unknown): asserts v is InvestmentTradeType {
  if (typeof v !== 'string' || !VALID_TRADE_TYPES.includes(v as InvestmentTradeType)) {
    throw new ValidationError(`Invalid trade type '${String(v)}'. Allowed: BUY, SELL.`);
  }
}

export function assertValidIpoStatus(v: unknown): asserts v is IpoApplicationStatus {
  if (typeof v !== 'string' || !VALID_IPO_STATUSES.includes(v as IpoApplicationStatus)) {
    throw new ValidationError(
      `Invalid IPO status '${String(v)}'. Allowed: ${VALID_IPO_STATUSES.join(', ')}.`
    );
  }
}

/**
 * Converts a positive quantity (up to 4 decimal places) into exact scaled integer micro-units.
 */
export function toScaledQuantity(quantity: number): number {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    throw new ValidationError('Trade quantity must be a positive finite number.');
  }
  const scaled = Math.round(quantity * QUANTITY_SCALE);
  if (scaled <= 0 || Math.abs(scaled - quantity * QUANTITY_SCALE) > 1e-6) {
    throw new ValidationError('Trade quantity supports at most 4 decimal places.');
  }
  return scaled;
}

export function fromScaledQuantity(scaled: number): number {
  return Number((scaled / QUANTITY_SCALE).toFixed(4));
}

export interface FifoComputationResult {
  totalQuantity: number;
  totalScaledQuantity: number;
  totalInvestedCostPaise: number;
  averageBuyPricePaise: number;
  realizedPnlPaise: number;
  lots: TradeLotView[];
  realizedMatches: RealizedTradeMatch[];
}

interface InternalLot {
  lotId: string;
  buyDate: string;
  buyScaledQty: number;
  remainingScaledQty: number;
  buyPricePerUnitPaise: number;
  chargesPaise: number;
  remainingChargesPaise: number;
}

function getTradeSequence(id: string): number {
  const match = /(\d+)$/.exec(id);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/**
 * Deterministic FIFO lot-level accounting engine for a single InvestmentInstrument.
 *
 * Rules:
 * - Trades are processed chronologically by `tradeDate` ascending, BUY before SELL on the
 *   same date, then deterministically by numeric creation sequence (never lexicographic ID).
 * - Uses scaled integer micro-units (1e4) so fractional MF/Gold units never drift.
 * - Rejects overselling (selling more units than currently held in open lots).
 * - Allocates buy & sell charges proportionally across consumed lots in integer paise.
 */
export function computeFifoLotsForInstrument(
  instrument: InvestmentInstrument,
  trades: InvestmentTrade[],
  asOfDate: string
): FifoComputationResult {
  parseISODate(asOfDate, 'asOfDate');

  const sorted = [...trades].sort((a, b) => {
    if (a.tradeDate !== b.tradeDate) return a.tradeDate.localeCompare(b.tradeDate);
    if (a.type !== b.type) return a.type === 'BUY' ? -1 : 1;
    const seqDiff = getTradeSequence(a.id) - getTradeSequence(b.id);
    if (seqDiff !== 0) return seqDiff;
    if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
    return a.id.localeCompare(b.id);
  });

  const lots: InternalLot[] = [];
  const realizedMatches: RealizedTradeMatch[] = [];
  let totalRealizedPnlPaise = 0;

  for (const tx of sorted) {
    const scaledQty = toScaledQuantity(tx.quantity);

    if (tx.type === 'BUY') {
      lots.push({
        lotId: tx.id,
        buyDate: tx.tradeDate,
        buyScaledQty: scaledQty,
        remainingScaledQty: scaledQty,
        buyPricePerUnitPaise: tx.pricePerUnitPaise,
        chargesPaise: tx.chargesPaise,
        remainingChargesPaise: tx.chargesPaise
      });
    } else {
      // SELL: consume oldest open BUY lots strictly FIFO
      let remainingSellScaled = scaledQty;
      let remainingSellCharges = tx.chargesPaise;

      const availableScaled = lots.reduce((s, l) => s + l.remainingScaledQty, 0);
      if (remainingSellScaled > availableScaled) {
        throw new ValidationError(
          `Cannot sell ${tx.quantity} units of ${instrument.symbol}: only ${fromScaledQuantity(availableScaled)} units held as of ${tx.tradeDate}.`
        );
      }

      for (const lot of lots) {
        if (remainingSellScaled <= 0) break;
        if (lot.remainingScaledQty <= 0) continue;

        const consumeScaled = Math.min(lot.remainingScaledQty, remainingSellScaled);
        const isLastOfLot = consumeScaled === lot.remainingScaledQty;
        const isLastOfSell = consumeScaled === remainingSellScaled;

        const allocatedBuyCharges = isLastOfLot
          ? lot.remainingChargesPaise
          : Math.round((lot.chargesPaise * consumeScaled) / lot.buyScaledQty);
        const allocatedSellCharges = isLastOfSell
          ? remainingSellCharges
          : Math.round((tx.chargesPaise * consumeScaled) / scaledQty);

        const buyPrincipalPaise = Math.round((consumeScaled * lot.buyPricePerUnitPaise) / QUANTITY_SCALE);
        const buyCostBasisPaise = buyPrincipalPaise + allocatedBuyCharges;

        const grossSellPaise = Math.round((consumeScaled * tx.pricePerUnitPaise) / QUANTITY_SCALE);
        const sellProceedsPaise = grossSellPaise - allocatedSellCharges;
        const realizedPnlPaise = sellProceedsPaise - buyCostBasisPaise;

        lot.remainingScaledQty -= consumeScaled;
        lot.remainingChargesPaise = Math.max(0, lot.remainingChargesPaise - allocatedBuyCharges);
        remainingSellScaled -= consumeScaled;
        remainingSellCharges = Math.max(0, remainingSellCharges - allocatedSellCharges);
        totalRealizedPnlPaise += realizedPnlPaise;

        realizedMatches.push({
          sellTradeId: tx.id,
          buyLotId: lot.lotId,
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          instrumentName: instrument.name,
          assetClass: instrument.assetClass,
          buyDate: lot.buyDate,
          sellDate: tx.tradeDate,
          holdingDays: Math.max(0, diffDays(lot.buyDate, tx.tradeDate)),
          quantity: fromScaledQuantity(consumeScaled),
          buyPricePerUnitPaise: lot.buyPricePerUnitPaise,
          sellPricePerUnitPaise: tx.pricePerUnitPaise,
          buyCostBasisPaise,
          sellProceedsPaise,
          realizedPnlPaise
        });
      }
    }
  }

  let totalScaledQuantity = 0;
  let totalInvestedCostPaise = 0;

  const lotViews: TradeLotView[] = lots.map(lot => {
    const remainingPrincipal = Math.round(
      (lot.remainingScaledQty * lot.buyPricePerUnitPaise) / QUANTITY_SCALE
    );
    const remainingCostBasisPaise =
      lot.remainingScaledQty > 0 ? remainingPrincipal + lot.remainingChargesPaise : 0;

    totalScaledQuantity += lot.remainingScaledQty;
    totalInvestedCostPaise += remainingCostBasisPaise;

    return {
      lotId: lot.lotId,
      buyDate: lot.buyDate,
      buyQuantity: fromScaledQuantity(lot.buyScaledQty),
      remainingQuantity: fromScaledQuantity(lot.remainingScaledQty),
      buyPricePerUnitPaise: lot.buyPricePerUnitPaise,
      chargesPaise: lot.chargesPaise,
      remainingCostBasisPaise,
      holdingDays: Math.max(0, diffDays(lot.buyDate, asOfDate)),
      isFullyLiquidated: lot.remainingScaledQty === 0
    };
  });

  const averageBuyPricePaise =
    totalScaledQuantity > 0
      ? Math.round((totalInvestedCostPaise * QUANTITY_SCALE) / totalScaledQuantity)
      : 0;

  return {
    totalQuantity: fromScaledQuantity(totalScaledQuantity),
    totalScaledQuantity,
    totalInvestedCostPaise,
    averageBuyPricePaise,
    realizedPnlPaise: totalRealizedPnlPaise,
    lots: lotViews,
    realizedMatches
  };
}

/**
 * Evaluates derived IPO read model metrics (blocked amount, listing gain/loss).
 */
export function evaluateIpoReadModel(ipo: IpoApplication): IpoApplicationReadModel {
  const totalBidAmountPaise = ipo.bidLotQuantity * ipo.bidPricePaise;
  const allottedAmountPaise = ipo.allottedQuantity * ipo.bidPricePaise;

  let listingGainLossPaise: number | null = null;
  let listingGainLossPercentBps: number | null = null;

  if (
    ipo.allottedQuantity > 0 &&
    ipo.listingOpenPricePaise !== undefined &&
    ipo.listingOpenPricePaise !== null
  ) {
    listingGainLossPaise =
      (ipo.listingOpenPricePaise - ipo.bidPricePaise) * ipo.allottedQuantity;
    listingGainLossPercentBps =
      allottedAmountPaise > 0
        ? Math.round((listingGainLossPaise * 10000) / allottedAmountPaise)
        : 0;
  }

  return {
    ...ipo,
    totalBidAmountPaise,
    allottedAmountPaise,
    listingGainLossPaise,
    listingGainLossPercentBps
  };
}
