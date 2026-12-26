import {
  InvestmentAssetClass,
  InvestmentInstrument,
  InvestmentSubCategory,
  InvestmentTrade,
  InvestmentTradeType,
  IpoApplication,
  IpoApplicationStatus
} from '../domain/types';
import { ValidationError } from '../domain/errors';

export interface CreateInstrumentData {
  symbol: string;
  isin?: string;
  name: string;
  assetClass: InvestmentAssetClass;
  subCategory?: InvestmentSubCategory;
  lastMarketPricePaise?: number | null;
  priceUpdatedAt?: string | null;
}

export interface UpdateInstrumentData {
  symbol?: string;
  isin?: string;
  name?: string;
  assetClass?: InvestmentAssetClass;
  subCategory?: InvestmentSubCategory;
  lastMarketPricePaise?: number | null;
  priceUpdatedAt?: string | null;
}

export interface CreateInvestmentTradeData {
  instrumentId: string;
  type: InvestmentTradeType;
  tradeDate: string;
  quantity: number;
  pricePerUnitPaise: number;
  chargesPaise?: number;
  notes?: string;
}

export interface CreateIpoData {
  companyName: string;
  symbol?: string;
  bidLotQuantity: number;
  bidPricePaise: number;
  applicationDate: string;
  status?: IpoApplicationStatus;
  allottedQuantity?: number;
  listingDate?: string | null;
  listingOpenPricePaise?: number | null;
  notes?: string;
}

export interface UpdateIpoData {
  companyName?: string;
  symbol?: string;
  bidLotQuantity?: number;
  bidPricePaise?: number;
  applicationDate?: string;
  status?: IpoApplicationStatus;
  allottedQuantity?: number;
  listingDate?: string | null;
  listingOpenPricePaise?: number | null;
  notes?: string;
}

export interface IInvestmentRepository {
  createInstrument(data: CreateInstrumentData): InvestmentInstrument;
  findInstrumentById(id: string): InvestmentInstrument | undefined;
  findInstrumentBySymbol(symbol: string): InvestmentInstrument | undefined;
  findAllInstruments(): InvestmentInstrument[];
  updateInstrument(id: string, patch: UpdateInstrumentData): InvestmentInstrument | undefined;
  deleteInstrument(id: string): boolean;

  createTrade(data: CreateInvestmentTradeData): InvestmentTrade;
  findTradeById(id: string): InvestmentTrade | undefined;
  findTradesByInstrumentId(instrumentId: string): InvestmentTrade[];
  findAllTrades(): InvestmentTrade[];
  deleteTrade(id: string): boolean;

  createIpo(data: CreateIpoData): IpoApplication;
  findIpoById(id: string): IpoApplication | undefined;
  findAllIpos(): IpoApplication[];
  updateIpo(id: string, patch: UpdateIpoData): IpoApplication | undefined;
  deleteIpo(id: string): boolean;
}

export class InMemoryInvestmentRepository implements IInvestmentRepository {
  private readonly instruments = new Map<string, InvestmentInstrument>();
  private readonly trades = new Map<string, InvestmentTrade>();
  private readonly ipos = new Map<string, IpoApplication>();

  private instrumentCounter = 1;
  private tradeCounter = 1;
  private ipoCounter = 1;

  createInstrument(data: CreateInstrumentData): InvestmentInstrument {
    if (!data.symbol || data.symbol.trim() === '') {
      throw new ValidationError('Instrument symbol is required.');
    }
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Instrument name is required.');
    }
    if (
      data.lastMarketPricePaise !== undefined &&
      data.lastMarketPricePaise !== null &&
      (!Number.isInteger(data.lastMarketPricePaise) || data.lastMarketPricePaise <= 0)
    ) {
      throw new ValidationError('lastMarketPricePaise must be a positive integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `inst_${this.instrumentCounter++}`;
    const hasPrice = data.lastMarketPricePaise !== undefined && data.lastMarketPricePaise !== null;

    const instrument: InvestmentInstrument = {
      id,
      symbol: data.symbol.trim().toUpperCase(),
      isin: data.isin ? data.isin.trim().toUpperCase() : undefined,
      name: data.name.trim(),
      assetClass: data.assetClass,
      subCategory: data.subCategory,
      lastMarketPricePaise: hasPrice ? data.lastMarketPricePaise! : null,
      priceUpdatedAt: hasPrice ? (data.priceUpdatedAt || now) : null,
      createdAt: now,
      updatedAt: now
    };

    this.instruments.set(id, instrument);
    return { ...instrument };
  }

  findInstrumentById(id: string): InvestmentInstrument | undefined {
    const inst = this.instruments.get(id);
    return inst ? { ...inst } : undefined;
  }

  findInstrumentBySymbol(symbol: string): InvestmentInstrument | undefined {
    const norm = (symbol || '').trim().toUpperCase();
    for (const inst of this.instruments.values()) {
      if (inst.symbol === norm) return { ...inst };
    }
    return undefined;
  }

  findAllInstruments(): InvestmentInstrument[] {
    return Array.from(this.instruments.values()).map(i => ({ ...i }));
  }

  updateInstrument(id: string, patch: UpdateInstrumentData): InvestmentInstrument | undefined {
    const existing = this.instruments.get(id);
    if (!existing) return undefined;

    if (patch.symbol !== undefined && patch.symbol.trim() === '') {
      throw new ValidationError('Instrument symbol cannot be empty.');
    }
    if (patch.name !== undefined && patch.name.trim() === '') {
      throw new ValidationError('Instrument name cannot be empty.');
    }
    if (
      patch.lastMarketPricePaise !== undefined &&
      patch.lastMarketPricePaise !== null &&
      (!Number.isInteger(patch.lastMarketPricePaise) || patch.lastMarketPricePaise <= 0)
    ) {
      throw new ValidationError('lastMarketPricePaise must be a positive integer in paise.');
    }

    const now = new Date().toISOString();
    const updatedPrice =
      'lastMarketPricePaise' in patch ? patch.lastMarketPricePaise ?? null : existing.lastMarketPricePaise;
    const updatedPriceAt =
      'priceUpdatedAt' in patch
        ? patch.priceUpdatedAt ?? null
        : ('lastMarketPricePaise' in patch
            ? (updatedPrice !== null ? now : null)
            : existing.priceUpdatedAt);

    const updated: InvestmentInstrument = {
      ...existing,
      symbol: patch.symbol !== undefined ? patch.symbol.trim().toUpperCase() : existing.symbol,
      isin: patch.isin !== undefined ? (patch.isin ? patch.isin.trim().toUpperCase() : undefined) : existing.isin,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      assetClass: patch.assetClass !== undefined ? patch.assetClass : existing.assetClass,
      subCategory: patch.subCategory !== undefined ? patch.subCategory : existing.subCategory,
      lastMarketPricePaise: updatedPrice,
      priceUpdatedAt: updatedPriceAt,
      updatedAt: now
    };

    this.instruments.set(id, updated);
    return { ...updated };
  }

  deleteInstrument(id: string): boolean {
    return this.instruments.delete(id);
  }

  createTrade(data: CreateInvestmentTradeData): InvestmentTrade {
    if (!Number.isInteger(data.pricePerUnitPaise) || data.pricePerUnitPaise <= 0) {
      throw new ValidationError('Trade pricePerUnitPaise must be a positive integer in paise.');
    }
    const charges = data.chargesPaise !== undefined ? data.chargesPaise : 0;
    if (!Number.isInteger(charges) || charges < 0) {
      throw new ValidationError('Trade chargesPaise must be a non-negative integer in paise.');
    }

    const id = `invtx_${this.tradeCounter++}`;
    const trade: InvestmentTrade = {
      id,
      instrumentId: data.instrumentId,
      type: data.type,
      tradeDate: data.tradeDate,
      quantity: data.quantity,
      pricePerUnitPaise: data.pricePerUnitPaise,
      chargesPaise: charges,
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: new Date().toISOString()
    };

    this.trades.set(id, trade);
    return { ...trade };
  }

  findTradeById(id: string): InvestmentTrade | undefined {
    const t = this.trades.get(id);
    return t ? { ...t } : undefined;
  }

  findTradesByInstrumentId(instrumentId: string): InvestmentTrade[] {
    return Array.from(this.trades.values())
      .filter(t => t.instrumentId === instrumentId)
      .map(t => ({ ...t }));
  }

  findAllTrades(): InvestmentTrade[] {
    return Array.from(this.trades.values()).map(t => ({ ...t }));
  }

  deleteTrade(id: string): boolean {
    return this.trades.delete(id);
  }

  createIpo(data: CreateIpoData): IpoApplication {
    if (!data.companyName || data.companyName.trim() === '') {
      throw new ValidationError('IPO companyName is required.');
    }
    if (!Number.isInteger(data.bidLotQuantity) || data.bidLotQuantity <= 0) {
      throw new ValidationError('IPO bidLotQuantity must be a positive integer.');
    }
    if (!Number.isInteger(data.bidPricePaise) || data.bidPricePaise <= 0) {
      throw new ValidationError('IPO bidPricePaise must be a positive integer in paise.');
    }
    const allotted = data.allottedQuantity !== undefined ? data.allottedQuantity : 0;
    if (!Number.isInteger(allotted) || allotted < 0 || allotted > data.bidLotQuantity) {
      throw new ValidationError('IPO allottedQuantity must be an integer between 0 and bidLotQuantity.');
    }
    if (
      data.listingOpenPricePaise !== undefined &&
      data.listingOpenPricePaise !== null &&
      (!Number.isInteger(data.listingOpenPricePaise) || data.listingOpenPricePaise <= 0)
    ) {
      throw new ValidationError('IPO listingOpenPricePaise must be a positive integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `ipo_${this.ipoCounter++}`;
    const ipo: IpoApplication = {
      id,
      companyName: data.companyName.trim(),
      symbol: data.symbol ? data.symbol.trim().toUpperCase() : undefined,
      bidLotQuantity: data.bidLotQuantity,
      bidPricePaise: data.bidPricePaise,
      applicationDate: data.applicationDate,
      status: data.status || 'APPLIED',
      allottedQuantity: allotted,
      listingDate: 'listingDate' in data ? data.listingDate : null,
      listingOpenPricePaise: 'listingOpenPricePaise' in data ? data.listingOpenPricePaise : null,
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.ipos.set(id, ipo);
    return { ...ipo };
  }

  findIpoById(id: string): IpoApplication | undefined {
    const ipo = this.ipos.get(id);
    return ipo ? { ...ipo } : undefined;
  }

  findAllIpos(): IpoApplication[] {
    return Array.from(this.ipos.values()).map(i => ({ ...i }));
  }

  updateIpo(id: string, patch: UpdateIpoData): IpoApplication | undefined {
    const existing = this.ipos.get(id);
    if (!existing) return undefined;

    const nextBidQty = patch.bidLotQuantity !== undefined ? patch.bidLotQuantity : existing.bidLotQuantity;
    const nextAllotted = patch.allottedQuantity !== undefined ? patch.allottedQuantity : existing.allottedQuantity;

    if (!Number.isInteger(nextBidQty) || nextBidQty <= 0) {
      throw new ValidationError('IPO bidLotQuantity must be a positive integer.');
    }
    if (!Number.isInteger(nextAllotted) || nextAllotted < 0 || nextAllotted > nextBidQty) {
      throw new ValidationError('IPO allottedQuantity must be an integer between 0 and bidLotQuantity.');
    }
    if (
      patch.bidPricePaise !== undefined &&
      (!Number.isInteger(patch.bidPricePaise) || patch.bidPricePaise <= 0)
    ) {
      throw new ValidationError('IPO bidPricePaise must be a positive integer in paise.');
    }
    if (
      patch.listingOpenPricePaise !== undefined &&
      patch.listingOpenPricePaise !== null &&
      (!Number.isInteger(patch.listingOpenPricePaise) || patch.listingOpenPricePaise <= 0)
    ) {
      throw new ValidationError('IPO listingOpenPricePaise must be a positive integer in paise.');
    }

    const updated: IpoApplication = {
      ...existing,
      companyName: patch.companyName !== undefined ? patch.companyName.trim() : existing.companyName,
      symbol: patch.symbol !== undefined ? (patch.symbol ? patch.symbol.trim().toUpperCase() : undefined) : existing.symbol,
      bidLotQuantity: nextBidQty,
      bidPricePaise: patch.bidPricePaise !== undefined ? patch.bidPricePaise : existing.bidPricePaise,
      applicationDate: patch.applicationDate !== undefined ? patch.applicationDate : existing.applicationDate,
      status: patch.status !== undefined ? patch.status : existing.status,
      allottedQuantity: nextAllotted,
      listingDate: 'listingDate' in patch ? patch.listingDate : existing.listingDate,
      listingOpenPricePaise: 'listingOpenPricePaise' in patch ? patch.listingOpenPricePaise : existing.listingOpenPricePaise,
      notes: patch.notes !== undefined ? (patch.notes ? patch.notes.trim() : undefined) : existing.notes,
      updatedAt: new Date().toISOString()
    };

    this.ipos.set(id, updated);
    return { ...updated };
  }

  deleteIpo(id: string): boolean {
    return this.ipos.delete(id);
  }
}
