import {
  AssetAllocationItem,
  InvestmentAssetClass,
  InvestmentHoldingReadModel,
  InvestmentInstrument,
  InvestmentPortfolioSummary,
  InvestmentSubCategory,
  InvestmentTrade,
  InvestmentTradeType,
  InvestmentTradesTelemetryResponse,
  IpoApplication,
  IpoApplicationReadModel,
  IpoApplicationStatus,
  OpenLotTelemetryItem,
  RealizedTradeMatch
} from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import {
  CreateInstrumentData,
  CreateIpoData,
  IInvestmentRepository,
  UpdateInstrumentData,
  UpdateIpoData
} from '../repositories/investment.repository';
import { diffDays, parseISODate } from './subscription-recurrence';
import { getIndianFinancialYearBounds } from './deposit-calculator';
import {
  ASSET_CLASS_LABELS,
  QUANTITY_SCALE,
  assertValidAssetClass,
  assertValidIpoStatus,
  assertValidSubCategory,
  assertValidTradeType,
  computeFifoLotsForInstrument,
  evaluateIpoReadModel,
  toScaledQuantity
} from './investment-fifo';

export interface RecordTradeDTO {
  instrumentId?: string;
  // Convenience auto-create fields when recording a BUY for a brand-new symbol
  symbol?: string;
  name?: string;
  isin?: string;
  assetClass?: InvestmentAssetClass;
  subCategory?: InvestmentSubCategory;
  lastMarketPricePaise?: number | null;

  type: InvestmentTradeType;
  tradeDate: string;
  quantity: number;
  pricePerUnitPaise: number;
  chargesPaise?: number;
  notes?: string;
}

export interface PortfolioOverview {
  holdings: InvestmentHoldingReadModel[];
  summary: InvestmentPortfolioSummary;
  trades: Array<InvestmentTrade & { symbol: string; instrumentName: string; assetClass: InvestmentAssetClass }>;
  ipos: IpoApplicationReadModel[];
}

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Investment Portfolio & IPO Lifecycle Service (Milestone 6).
 *
 * Architectural & Financial Invariants:
 * - Strictly isolates user-recorded trade facts from external/manual market prices.
 * - Never invents or guesses market prices; stale/unpriced holdings are explicitly flagged.
 * - Exact FIFO lot accounting using scaled integer micro-units (1e4) & integer paise.
 * - Never mutates bank/savings account balances or fabricates ledger transactions.
 * - Tax telemetry (`GET /api/v1/internal/cfo/investment-trades`) exports raw FIFO holding
 *   periods and realized gains/losses only (Section 111A/112A STCG/LTCG belongs to Nidhish).
 */
export class InvestmentService {
  constructor(private investmentRepo: IInvestmentRepository) {}

  createInstrument(dto: CreateInstrumentData): InvestmentInstrument {
    if (!dto.symbol || typeof dto.symbol !== 'string' || dto.symbol.trim() === '') {
      throw new ValidationError('Instrument symbol is required.');
    }
    if (!dto.name || typeof dto.name !== 'string' || dto.name.trim() === '') {
      throw new ValidationError('Instrument name is required.');
    }
    assertValidAssetClass(dto.assetClass);
    if (dto.subCategory !== undefined) {
      assertValidSubCategory(dto.subCategory);
    }

    const existing = this.investmentRepo.findInstrumentBySymbol(dto.symbol);
    if (existing) {
      throw new ValidationError(`Instrument with symbol '${existing.symbol}' already exists.`);
    }

    return this.investmentRepo.createInstrument(dto);
  }

  getInstrumentById(id: string): InvestmentInstrument {
    const inst = this.investmentRepo.findInstrumentById(id);
    if (!inst) {
      throw new NotFoundError(`Instrument not found: ${id}`);
    }
    return inst;
  }

  getInstruments(): InvestmentInstrument[] {
    return this.investmentRepo.findAllInstruments();
  }

  updateInstrument(id: string, dto: UpdateInstrumentData): InvestmentInstrument {
    const existing = this.getInstrumentById(id);
    if (dto.assetClass !== undefined) {
      assertValidAssetClass(dto.assetClass);
    }
    if (dto.subCategory !== undefined) {
      assertValidSubCategory(dto.subCategory);
    }
    if (dto.symbol !== undefined) {
      const normalized = dto.symbol.trim().toUpperCase();
      const collision = this.investmentRepo.findInstrumentBySymbol(normalized);
      if (collision && collision.id !== existing.id) {
        throw new ValidationError(`Instrument with symbol '${normalized}' already exists.`);
      }
    }
    const updated = this.investmentRepo.updateInstrument(id, dto);
    if (!updated) {
      throw new NotFoundError(`Instrument not found: ${id}`);
    }
    return updated;
  }

  updateMarketPrice(
    id: string,
    lastMarketPricePaise: number | null,
    priceUpdatedAt?: string | null
  ): InvestmentInstrument {
    this.getInstrumentById(id);
    if (
      lastMarketPricePaise !== null &&
      (!Number.isInteger(lastMarketPricePaise) || lastMarketPricePaise <= 0)
    ) {
      throw new ValidationError('lastMarketPricePaise must be a positive integer in paise or null.');
    }
    const updated = this.investmentRepo.updateInstrument(id, {
      lastMarketPricePaise,
      priceUpdatedAt:
        lastMarketPricePaise === null ? null : (priceUpdatedAt || new Date().toISOString())
    });
    if (!updated) {
      throw new NotFoundError(`Instrument not found: ${id}`);
    }
    return updated;
  }

  deleteInstrument(id: string): boolean {
    const inst = this.getInstrumentById(id);
    const trades = this.investmentRepo.findTradesByInstrumentId(id);
    if (trades.length > 0) {
      throw new ValidationError(
        `Cannot delete instrument '${inst.symbol}' because it has ${trades.length} recorded trade(s).`
      );
    }
    return this.investmentRepo.deleteInstrument(id);
  }

  recordTrade(dto: RecordTradeDTO): InvestmentTrade {
    assertValidTradeType(dto.type);
    parseISODate(dto.tradeDate, 'tradeDate');
    toScaledQuantity(dto.quantity);

    if (!Number.isInteger(dto.pricePerUnitPaise) || dto.pricePerUnitPaise <= 0) {
      throw new ValidationError('Trade pricePerUnitPaise must be a positive integer in paise.');
    }
    const chargesPaise = dto.chargesPaise !== undefined ? dto.chargesPaise : 0;
    if (!Number.isInteger(chargesPaise) || chargesPaise < 0) {
      throw new ValidationError('Trade chargesPaise must be a non-negative integer in paise.');
    }

    let instrument: InvestmentInstrument | undefined;
    if (dto.instrumentId) {
      instrument = this.investmentRepo.findInstrumentById(dto.instrumentId);
      if (!instrument) {
        throw new NotFoundError(`Instrument not found: ${dto.instrumentId}`);
      }
    } else if (dto.symbol && dto.symbol.trim() !== '') {
      instrument = this.investmentRepo.findInstrumentBySymbol(dto.symbol);
      if (!instrument) {
        if (dto.type === 'SELL') {
          throw new ValidationError(
            `Cannot record SELL for unknown symbol '${dto.symbol.trim().toUpperCase()}': no holdings exist.`
          );
        }
        if (!dto.name || dto.name.trim() === '') {
          throw new ValidationError('Instrument name is required when adding a new symbol.');
        }
        if (!dto.assetClass) {
          throw new ValidationError('Instrument assetClass is required when adding a new symbol.');
        }
        instrument = this.createInstrument({
          symbol: dto.symbol,
          name: dto.name,
          isin: dto.isin,
          assetClass: dto.assetClass,
          subCategory: dto.subCategory,
          lastMarketPricePaise: dto.lastMarketPricePaise ?? null
        });
      }
    } else {
      throw new ValidationError('Either instrumentId or symbol is required to record a trade.');
    }

    // Validate FIFO solvency BEFORE persisting (prevents overselling on any historical date)
    const existingTrades = this.investmentRepo.findTradesByInstrumentId(instrument.id);
    const simulatedTrade: InvestmentTrade = {
      id: 'invtx_pending',
      instrumentId: instrument.id,
      type: dto.type,
      tradeDate: dto.tradeDate,
      quantity: dto.quantity,
      pricePerUnitPaise: dto.pricePerUnitPaise,
      chargesPaise,
      notes: dto.notes,
      createdAt: new Date().toISOString()
    };

    const refDate = dto.tradeDate > getTodayISODate() ? dto.tradeDate : getTodayISODate();
    computeFifoLotsForInstrument(instrument, [...existingTrades, simulatedTrade], refDate);

    return this.investmentRepo.createTrade({
      instrumentId: instrument.id,
      type: dto.type,
      tradeDate: dto.tradeDate,
      quantity: dto.quantity,
      pricePerUnitPaise: dto.pricePerUnitPaise,
      chargesPaise,
      notes: dto.notes
    });
  }

  deleteTrade(id: string): boolean {
    const existing = this.investmentRepo.findTradeById(id);
    if (!existing) {
      throw new NotFoundError(`Investment trade not found: ${id}`);
    }
    const instrument = this.getInstrumentById(existing.instrumentId);
    const remaining = this.investmentRepo
      .findTradesByInstrumentId(existing.instrumentId)
      .filter(t => t.id !== id);

    // Ensure deleting a BUY trade doesn't orphan later SELL trades
    computeFifoLotsForInstrument(instrument, remaining, getTodayISODate());
    return this.investmentRepo.deleteTrade(id);
  }

  createIpo(dto: CreateIpoData): IpoApplicationReadModel {
    parseISODate(dto.applicationDate, 'applicationDate');
    if (dto.status !== undefined) {
      assertValidIpoStatus(dto.status);
    }
    if (dto.listingDate !== undefined && dto.listingDate !== null) {
      parseISODate(dto.listingDate, 'listingDate');
    }
    const created = this.investmentRepo.createIpo(dto);
    return evaluateIpoReadModel(created);
  }

  updateIpo(id: string, dto: UpdateIpoData): IpoApplicationReadModel {
    const existing = this.investmentRepo.findIpoById(id);
    if (!existing) {
      throw new NotFoundError(`IPO application not found: ${id}`);
    }
    if (dto.applicationDate !== undefined) {
      parseISODate(dto.applicationDate, 'applicationDate');
    }
    if (dto.status !== undefined) {
      assertValidIpoStatus(dto.status);
    }
    if (dto.listingDate !== undefined && dto.listingDate !== null) {
      parseISODate(dto.listingDate, 'listingDate');
    }
    const updated = this.investmentRepo.updateIpo(id, dto);
    if (!updated) {
      throw new NotFoundError(`IPO application not found: ${id}`);
    }
    return evaluateIpoReadModel(updated);
  }

  deleteIpo(id: string): boolean {
    const existing = this.investmentRepo.findIpoById(id);
    if (!existing) {
      throw new NotFoundError(`IPO application not found: ${id}`);
    }
    return this.investmentRepo.deleteIpo(id);
  }

  getIpos(): IpoApplicationReadModel[] {
    return this.investmentRepo
      .findAllIpos()
      .map(evaluateIpoReadModel)
      .sort((a, b) => b.applicationDate.localeCompare(a.applicationDate) || b.id.localeCompare(a.id));
  }

  getPortfolioOverview(options?: {
    asOfDate?: string;
    assetClass?: InvestmentAssetClass;
  }): PortfolioOverview {
    const refDate = options?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    if (options?.assetClass !== undefined) {
      assertValidAssetClass(options.assetClass);
    }

    const instruments = this.investmentRepo.findAllInstruments();
    const instrumentMap = new Map(instruments.map(i => [i.id, i]));
    const allTrades = this.investmentRepo.findAllTrades();
    const ipos = this.getIpos();

    const holdings: InvestmentHoldingReadModel[] = [];
    let totalInvestedCostPaise = 0;
    let totalCurrentValuePaise = 0;
    let totalRealizedPnlPaise = 0;
    let stalePriceCount = 0;
    const allocMap = new Map<InvestmentAssetClass, { invested: number; current: number; count: number }>();

    for (const inst of instruments) {
      if (options?.assetClass && inst.assetClass !== options.assetClass) {
        continue;
      }
      const instTrades = allTrades.filter(t => t.instrumentId === inst.id);
      const fifo = computeFifoLotsForInstrument(inst, instTrades, refDate);
      totalRealizedPnlPaise += fifo.realizedPnlPaise;

      // Include instruments that either have open quantity or recorded trades
      if (instTrades.length === 0 && fifo.totalScaledQuantity === 0) {
        continue;
      }

      const hasMarketPrice = inst.lastMarketPricePaise !== null;
      let isPriceStale = true;
      if (hasMarketPrice && inst.priceUpdatedAt) {
        const updatedIso = inst.priceUpdatedAt.slice(0, 10);
        try {
          isPriceStale = diffDays(updatedIso, refDate) > 1;
        } catch {
          isPriceStale = true;
        }
      }

      let currentValuePaise = 0;
      let unrealizedPnlPaise = 0;
      let unrealizedPnlPercentBps = 0;

      if (fifo.totalScaledQuantity > 0) {
        if (hasMarketPrice) {
          currentValuePaise = Math.round(
            (fifo.totalScaledQuantity * inst.lastMarketPricePaise!) / QUANTITY_SCALE
          );
          unrealizedPnlPaise = currentValuePaise - fifo.totalInvestedCostPaise;
          unrealizedPnlPercentBps =
            fifo.totalInvestedCostPaise > 0
              ? Math.round((unrealizedPnlPaise * 10000) / fifo.totalInvestedCostPaise)
              : 0;
        } else {
          // Strict invariant: never invent or guess market price; fall back to cost basis and flag unpriced/stale
          currentValuePaise = fifo.totalInvestedCostPaise;
          unrealizedPnlPaise = 0;
          unrealizedPnlPercentBps = 0;
        }

        totalInvestedCostPaise += fifo.totalInvestedCostPaise;
        totalCurrentValuePaise += currentValuePaise;
        if (isPriceStale) {
          stalePriceCount++;
        }

        const bucket = allocMap.get(inst.assetClass) || { invested: 0, current: 0, count: 0 };
        bucket.invested += fifo.totalInvestedCostPaise;
        bucket.current += currentValuePaise;
        bucket.count += 1;
        allocMap.set(inst.assetClass, bucket);
      }

      holdings.push({
        instrument: inst,
        totalQuantity: fifo.totalQuantity,
        averageBuyPricePaise: fifo.averageBuyPricePaise,
        totalInvestedCostPaise: fifo.totalInvestedCostPaise,
        currentValuePaise,
        unrealizedPnlPaise,
        unrealizedPnlPercentBps,
        realizedPnlPaise: fifo.realizedPnlPaise,
        hasMarketPrice,
        isPriceStale,
        openLotsCount: fifo.lots.filter(l => !l.isFullyLiquidated).length,
        lots: fifo.lots
      });
    }

    // Active open holdings first by current value desc, then fully exited holdings
    holdings.sort((a, b) => {
      const aOpen = a.totalQuantity > 0 ? 0 : 1;
      const bOpen = b.totalQuantity > 0 ? 0 : 1;
      if (aOpen !== bOpen) return aOpen - bOpen;
      if (b.currentValuePaise !== a.currentValuePaise) {
        return b.currentValuePaise - a.currentValuePaise;
      }
      return a.instrument.symbol.localeCompare(b.instrument.symbol);
    });

    const totalUnrealizedPnlPaise = totalCurrentValuePaise - totalInvestedCostPaise;
    const totalUnrealizedPnlPercentBps =
      totalInvestedCostPaise > 0
        ? Math.round((totalUnrealizedPnlPaise * 10000) / totalInvestedCostPaise)
        : 0;

    const allocation: AssetAllocationItem[] = Array.from(allocMap.entries())
      .map(([assetClass, v]) => ({
        assetClass,
        label: ASSET_CLASS_LABELS[assetClass],
        investedCostPaise: v.invested,
        currentValuePaise: v.current,
        allocationPercentBps:
          totalCurrentValuePaise > 0
            ? Math.round((v.current * 10000) / totalCurrentValuePaise)
            : 0,
        holdingsCount: v.count
      }))
      .sort((a, b) => b.currentValuePaise - a.currentValuePaise);

    const blockedIpoAmountPaise = ipos
      .filter(i => i.status === 'APPLIED')
      .reduce((s, i) => s + i.totalBidAmountPaise, 0);

    const enrichedTrades = allTrades
      .filter(t => {
        if (!options?.assetClass) return true;
        const inst = instrumentMap.get(t.instrumentId);
        return inst?.assetClass === options.assetClass;
      })
      .map(t => {
        const inst = instrumentMap.get(t.instrumentId);
        return {
          ...t,
          symbol: inst ? inst.symbol : 'UNKNOWN',
          instrumentName: inst ? inst.name : 'Unknown Instrument',
          assetClass: inst ? inst.assetClass : ('EQUITY_STOCK' as InvestmentAssetClass)
        };
      })
      .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || b.id.localeCompare(a.id));

    return {
      holdings,
      summary: {
        holdingsCount: holdings.filter(h => h.totalQuantity > 0).length,
        totalInvestedCostPaise,
        totalCurrentValuePaise,
        totalUnrealizedPnlPaise,
        totalUnrealizedPnlPercentBps,
        totalRealizedPnlPaise,
        stalePriceCount,
        blockedIpoAmountPaise,
        allocation
      },
      trades: enrichedTrades,
      ipos
    };
  }

  /**
   * Vignesh -> Nidhish Capital Gains Tax Telemetry (`GET /api/v1/internal/cfo/investment-trades`).
   * Provides deterministic FIFO matched trades with holdingDays & assetClass facts;
   * STCG/LTCG Section 111A/112A classification and tax math belong strictly to Nidhish.
   */
  getInvestmentTradesTelemetry(
    asOfDate?: string,
    scope: 'fy' | 'all' = 'fy'
  ): InvestmentTradesTelemetryResponse {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const fy = getIndianFinancialYearBounds(refDate);

    const instruments = this.investmentRepo.findAllInstruments();
    const allTrades = this.investmentRepo.findAllTrades();
    const realizedTrades: RealizedTradeMatch[] = [];
    const openLots: OpenLotTelemetryItem[] = [];

    for (const inst of instruments) {
      const instTrades = allTrades.filter(t => t.instrumentId === inst.id);
      if (instTrades.length === 0) continue;
      const fifo = computeFifoLotsForInstrument(inst, instTrades, refDate);

      for (const m of fifo.realizedMatches) {
        if (scope === 'all' || (m.sellDate >= fy.fyStartDate && m.sellDate <= fy.fyEndDate)) {
          realizedTrades.push(m);
        }
      }

      for (const lot of fifo.lots) {
        if (!lot.isFullyLiquidated) {
          openLots.push({
            lotId: lot.lotId,
            instrumentId: inst.id,
            symbol: inst.symbol,
            instrumentName: inst.name,
            assetClass: inst.assetClass,
            buyDate: lot.buyDate,
            remainingQuantity: lot.remainingQuantity,
            buyPricePerUnitPaise: lot.buyPricePerUnitPaise,
            remainingCostBasisPaise: lot.remainingCostBasisPaise,
            holdingDays: lot.holdingDays
          });
        }
      }
    }

    realizedTrades.sort(
      (a, b) => a.sellDate.localeCompare(b.sellDate) || a.sellTradeId.localeCompare(b.sellTradeId)
    );
    openLots.sort((a, b) => a.buyDate.localeCompare(b.buyDate) || a.lotId.localeCompare(b.lotId));

    const ipoListingEvents = this.getIpos().filter(
      ipo => ipo.allottedQuantity > 0 && ipo.listingDate && ipo.listingOpenPricePaise !== null
    );

    return {
      financialYear: fy.financialYear,
      fyStartDate: fy.fyStartDate,
      fyEndDate: fy.fyEndDate,
      asOfDate: refDate,
      totalRealizedPnlPaise: realizedTrades.reduce((s, r) => s + r.realizedPnlPaise, 0),
      realizedTrades,
      openLots,
      ipoListingEvents
    };
  }
}
