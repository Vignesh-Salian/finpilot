import {
  PropertiesSummary,
  PropertyAsset,
  PropertyImprovement,
  PropertyReadModel,
  PropertyStatus,
  PropertyType,
  RealEstateRentalTelemetryItem,
  RealEstateSaleTelemetryItem,
  RealEstateTradesTelemetryResponse
} from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import {
  CreatePropertyData,
  CreatePropertyImprovementData,
  IPropertyRepository,
  UpdatePropertyData
} from '../repositories/property.repository';
import { parseISODate } from './subscription-recurrence';
import { getIndianFinancialYearBounds } from './deposit-calculator';
import {
  assertValidPropertyStatus,
  assertValidPropertyType,
  evaluatePropertyReadModel
} from './property-calculator';

export type CreatePropertyDTO = CreatePropertyData;
export type UpdatePropertyDTO = UpdatePropertyData;

export interface AddImprovementDTO {
  expenseDate: string;
  amountPaise: number;
  description: string;
  invoiceDocumentRef?: string;
}

export interface RecordPropertySaleDTO {
  saleDate: string;
  saleProceedsPaise: number;
  saleExpensesPaise?: number;
}

export interface PropertiesOverview {
  properties: PropertyReadModel[];
  summary: PropertiesSummary;
}

function getTodayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Real Estate & Plot Investments Service (Milestone 7).
 *
 * Architectural & Financial Invariants:
 * - Strictly separates auditable Documented Cost Basis (Book Value) from manual Estimated Market Value.
 * - Never invents or guesses automatic property valuations.
 * - Unrealized paper gains never enter realized tax telemetry; only SOLD properties do.
 * - Never mutates liquid bank account balances or creates ledger transactions.
 * - Tax telemetry (`GET /api/v1/internal/cfo/real-estate-trades`) exports raw sale, improvement,
 *   and rental facts only (Section 54, 54EC, 194-IA, and 24(a)/(b) belong to Nidhish).
 */
export class PropertyService {
  constructor(private propertyRepo: IPropertyRepository) {}

  createProperty(dto: CreatePropertyDTO): PropertyAsset {
    assertValidPropertyType(dto.type);
    if (dto.status !== undefined) {
      assertValidPropertyStatus(dto.status);
    }
    parseISODate(dto.purchaseDate, 'purchaseDate');

    if (dto.valuationDate !== undefined && dto.valuationDate !== null) {
      parseISODate(dto.valuationDate, 'valuationDate');
    }

    const effectiveStatus = dto.status || 'OWNED_SELF_OCCUPIED';
    if (effectiveStatus === 'SOLD') {
      if (!dto.saleDate) {
        throw new ValidationError('saleDate is required when property status is SOLD.');
      }
      parseISODate(dto.saleDate, 'saleDate');
      if (dto.saleDate < dto.purchaseDate) {
        throw new ValidationError(
          `Property saleDate (${dto.saleDate}) cannot be earlier than purchaseDate (${dto.purchaseDate}).`
        );
      }
      if (
        dto.saleProceedsPaise === undefined ||
        dto.saleProceedsPaise === null ||
        !Number.isInteger(dto.saleProceedsPaise) ||
        dto.saleProceedsPaise <= 0
      ) {
        throw new ValidationError('saleProceedsPaise must be a positive integer when property status is SOLD.');
      }
    } else if (dto.saleDate !== undefined && dto.saleDate !== null) {
      parseISODate(dto.saleDate, 'saleDate');
    }

    return this.propertyRepo.createProperty(dto);
  }

  getPropertyById(id: string): PropertyAsset {
    const prop = this.propertyRepo.findPropertyById(id);
    if (!prop) {
      throw new NotFoundError(`Property not found: ${id}`);
    }
    return prop;
  }

  updateProperty(id: string, dto: UpdatePropertyDTO): PropertyAsset {
    const existing = this.getPropertyById(id);

    if (dto.type !== undefined) {
      assertValidPropertyType(dto.type);
    }
    if (dto.status !== undefined) {
      assertValidPropertyStatus(dto.status);
    }
    const effectivePurchaseDate = dto.purchaseDate !== undefined ? dto.purchaseDate : existing.purchaseDate;
    if (dto.purchaseDate !== undefined) {
      parseISODate(dto.purchaseDate, 'purchaseDate');
    }
    if (dto.valuationDate !== undefined && dto.valuationDate !== null) {
      parseISODate(dto.valuationDate, 'valuationDate');
    }

    const effectiveStatus = dto.status !== undefined ? dto.status : existing.status;
    const effectiveSaleDate = 'saleDate' in dto ? dto.saleDate : existing.saleDate;
    const effectiveSaleProceeds = 'saleProceedsPaise' in dto ? dto.saleProceedsPaise : existing.saleProceedsPaise;

    if (effectiveStatus === 'SOLD') {
      if (!effectiveSaleDate) {
        throw new ValidationError('saleDate is required when property status is SOLD.');
      }
      parseISODate(effectiveSaleDate, 'saleDate');
      if (effectiveSaleDate < effectivePurchaseDate) {
        throw new ValidationError(
          `Property saleDate (${effectiveSaleDate}) cannot be earlier than purchaseDate (${effectivePurchaseDate}).`
        );
      }
      if (
        effectiveSaleProceeds === undefined ||
        effectiveSaleProceeds === null ||
        !Number.isInteger(effectiveSaleProceeds) ||
        effectiveSaleProceeds <= 0
      ) {
        throw new ValidationError('saleProceedsPaise must be a positive integer when property status is SOLD.');
      }
    }

    // Ensure existing improvements stay within [purchaseDate, saleDate]
    const existingImps = this.propertyRepo.findImprovementsByPropertyId(id);
    for (const imp of existingImps) {
      if (imp.expenseDate < effectivePurchaseDate) {
        throw new ValidationError(
          `Cannot set purchaseDate (${effectivePurchaseDate}) after existing improvement date (${imp.expenseDate}).`
        );
      }
      if (effectiveStatus === 'SOLD' && effectiveSaleDate && imp.expenseDate > effectiveSaleDate) {
        throw new ValidationError(
          `Cannot set saleDate (${effectiveSaleDate}) before existing improvement date (${imp.expenseDate}).`
        );
      }
    }

    const updated = this.propertyRepo.updateProperty(id, dto);
    if (!updated) {
      throw new NotFoundError(`Property not found: ${id}`);
    }
    return updated;
  }

  updateValuation(
    id: string,
    currentEstimatedValuePaise: number | null,
    valuationDate?: string | null
  ): PropertyAsset {
    const existing = this.getPropertyById(id);
    if (existing.status === 'SOLD') {
      throw new ValidationError('Cannot update market valuation of a SOLD property.');
    }
    if (
      currentEstimatedValuePaise !== null &&
      (!Number.isInteger(currentEstimatedValuePaise) || currentEstimatedValuePaise <= 0)
    ) {
      throw new ValidationError('currentEstimatedValuePaise must be a positive integer in paise or null.');
    }
    if (valuationDate !== undefined && valuationDate !== null) {
      parseISODate(valuationDate, 'valuationDate');
    }
    const updated = this.propertyRepo.updateProperty(id, {
      currentEstimatedValuePaise,
      valuationDate:
        currentEstimatedValuePaise === null ? null : (valuationDate ?? getTodayISODate())
    });
    if (!updated) {
      throw new NotFoundError(`Property not found: ${id}`);
    }
    return updated;
  }

  recordSale(id: string, dto: RecordPropertySaleDTO): PropertyAsset {
    const existing = this.getPropertyById(id);
    if (existing.status === 'SOLD') {
      throw new ValidationError(`Property '${existing.name}' is already marked as SOLD.`);
    }
    parseISODate(dto.saleDate, 'saleDate');
    if (dto.saleDate < existing.purchaseDate) {
      throw new ValidationError(
        `Property saleDate (${dto.saleDate}) cannot be earlier than purchaseDate (${existing.purchaseDate}).`
      );
    }
    if (!Number.isInteger(dto.saleProceedsPaise) || dto.saleProceedsPaise <= 0) {
      throw new ValidationError('saleProceedsPaise must be a positive integer in paise.');
    }
    const saleExpenses = dto.saleExpensesPaise ?? 0;
    if (!Number.isInteger(saleExpenses) || saleExpenses < 0) {
      throw new ValidationError('saleExpensesPaise must be a non-negative integer in paise.');
    }

    const existingImps = this.propertyRepo.findImprovementsByPropertyId(id);
    for (const imp of existingImps) {
      if (imp.expenseDate > dto.saleDate) {
        throw new ValidationError(
          `Sale date (${dto.saleDate}) cannot precede documented improvement date (${imp.expenseDate}).`
        );
      }
    }

    const updated = this.propertyRepo.updateProperty(id, {
      status: 'SOLD',
      saleDate: dto.saleDate,
      saleProceedsPaise: dto.saleProceedsPaise,
      saleExpensesPaise: saleExpenses
    });
    if (!updated) {
      throw new NotFoundError(`Property not found: ${id}`);
    }
    return updated;
  }

  deleteProperty(id: string): boolean {
    this.getPropertyById(id);
    return this.propertyRepo.deleteProperty(id);
  }

  addImprovement(propertyId: string, dto: AddImprovementDTO): PropertyImprovement {
    const prop = this.getPropertyById(propertyId);
    if (prop.status === 'SOLD') {
      throw new ValidationError(
        'Cannot add capital improvements to a SOLD property (historical audit trail is locked).'
      );
    }
    parseISODate(dto.expenseDate, 'expenseDate');
    if (dto.expenseDate < prop.purchaseDate) {
      throw new ValidationError(
        `Improvement expenseDate (${dto.expenseDate}) cannot be earlier than property purchaseDate (${prop.purchaseDate}).`
      );
    }
    const createData: CreatePropertyImprovementData = {
      propertyId,
      expenseDate: dto.expenseDate,
      amountPaise: dto.amountPaise,
      description: dto.description,
      invoiceDocumentRef: dto.invoiceDocumentRef
    };
    return this.propertyRepo.createImprovement(createData);
  }

  deleteImprovement(propertyId: string, improvementId: string): boolean {
    const prop = this.getPropertyById(propertyId);
    if (prop.status === 'SOLD') {
      throw new ValidationError(
        'Cannot delete capital improvements from a SOLD property (historical audit trail is locked).'
      );
    }
    const imp = this.propertyRepo.findImprovementById(improvementId);
    if (!imp || imp.propertyId !== propertyId) {
      throw new NotFoundError(`Capital improvement not found: ${improvementId}`);
    }
    return this.propertyRepo.deleteImprovement(improvementId);
  }

  getPropertyReadModel(id: string, asOfDate?: string): PropertyReadModel {
    const prop = this.getPropertyById(id);
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const imps = this.propertyRepo.findImprovementsByPropertyId(id);
    return evaluatePropertyReadModel(prop, imps, refDate);
  }

  getPropertiesOverview(options?: {
    asOfDate?: string;
    type?: PropertyType;
    status?: PropertyStatus;
  }): PropertiesOverview {
    const refDate = options?.asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    if (options?.type !== undefined) {
      assertValidPropertyType(options.type);
    }
    if (options?.status !== undefined) {
      assertValidPropertyStatus(options.status);
    }

    let rawProps = this.propertyRepo.findAllProperties();
    if (options?.type) {
      rawProps = rawProps.filter(p => p.type === options.type);
    }
    if (options?.status) {
      rawProps = rawProps.filter(p => p.status === options.status);
    }

    const models = rawProps.map(p =>
      evaluatePropertyReadModel(p, this.propertyRepo.findImprovementsByPropertyId(p.id), refDate)
    );

    // Owned properties first by effectiveCurrentValuePaise desc, then SOLD properties
    models.sort((a, b) => {
      const aSold = a.status === 'SOLD' ? 1 : 0;
      const bSold = b.status === 'SOLD' ? 1 : 0;
      if (aSold !== bSold) return aSold - bSold;
      if (b.effectiveCurrentValuePaise !== a.effectiveCurrentValuePaise) {
        return b.effectiveCurrentValuePaise - a.effectiveCurrentValuePaise;
      }
      return a.id.localeCompare(b.id);
    });

    const owned = models.filter(m => m.status !== 'SOLD');
    const sold = models.filter(m => m.status === 'SOLD');
    const rented = owned.filter(m => m.status === 'OWNED_RENTED_OUT');
    const appraisedOwned = owned.filter(m => m.hasMarketValuation);

    const totalCostBasisPaise = owned.reduce((s, m) => s + m.totalCostBasisPaise, 0);
    const totalCurrentValuePaise = owned.reduce((s, m) => s + m.effectiveCurrentValuePaise, 0);
    const totalUnrealizedGainPaise = appraisedOwned.reduce((s, m) => s + m.unrealizedGainPaise, 0);
    const appraisedCostBasisPaise = appraisedOwned.reduce((s, m) => s + m.totalCostBasisPaise, 0);
    const totalUnrealizedGainPercentBps =
      appraisedCostBasisPaise > 0
        ? Math.round((totalUnrealizedGainPaise * 10000) / appraisedCostBasisPaise)
        : 0;
    const totalRealizedGainPaise = sold.reduce((s, m) => s + (m.realizedGainPaise || 0), 0);
    const totalMonthlyRentalPaise = rented.reduce((s, m) => s + m.monthlyRentalIncomePaise, 0);
    const totalAnnualRentalPaise = rented.reduce((s, m) => s + m.annualRentalIncomePaise, 0);
    const totalAnnualMunicipalTaxPaise = owned.reduce((s, m) => s + m.annualMunicipalTaxPaise, 0);

    return {
      properties: models,
      summary: {
        ownedCount: owned.length,
        soldCount: sold.length,
        rentedCount: rented.length,
        unappraisedCount: owned.filter(m => !m.hasMarketValuation).length,
        totalCostBasisPaise,
        totalCurrentValuePaise,
        totalUnrealizedGainPaise,
        totalUnrealizedGainPercentBps,
        totalRealizedGainPaise,
        totalMonthlyRentalPaise,
        totalAnnualRentalPaise,
        totalAnnualMunicipalTaxPaise
      }
    };
  }

  /**
   * Vignesh -> Nidhish Real Estate & Rental Tax Telemetry (`GET /api/v1/internal/cfo/real-estate-trades`).
   * Supplies strictly read-only documented acquisition, improvement, sale, and rental facts;
   * Section 54/54EC rollover relief, Section 194-IA TDS, and Section 24(a)/(b) deductions belong to Nidhish.
   */
  getRealEstateTradesTelemetry(
    asOfDate?: string,
    scope: 'fy' | 'all' = 'fy'
  ): RealEstateTradesTelemetryResponse {
    const refDate = asOfDate || getTodayISODate();
    parseISODate(refDate, 'asOfDate');
    const fy = getIndianFinancialYearBounds(refDate);

    const allProps = this.propertyRepo.findAllProperties();
    const realizedSales: RealEstateSaleTelemetryItem[] = [];
    const rentalProperties: RealEstateRentalTelemetryItem[] = [];

    for (const p of allProps) {
      const model = evaluatePropertyReadModel(
        p,
        this.propertyRepo.findImprovementsByPropertyId(p.id),
        refDate
      );

      // Strict invariant: unrealized paper gains NEVER trigger realized sales telemetry
      if (
        model.status === 'SOLD' &&
        model.saleDate &&
        model.saleProceedsPaise !== undefined &&
        model.saleProceedsPaise !== null &&
        model.realizedGainPaise !== null
      ) {
        if (scope === 'all' || (model.saleDate >= fy.fyStartDate && model.saleDate <= fy.fyEndDate)) {
          realizedSales.push({
            propertyId: model.id,
            propertyName: model.name,
            propertyType: model.type,
            location: model.location,
            purchaseDate: model.purchaseDate,
            saleDate: model.saleDate,
            holdingDays: model.holdingDays,
            basePurchasePricePaise: model.basePurchasePricePaise,
            stampDutyAndRegistrationPaise: model.stampDutyAndRegistrationPaise,
            accumulatedImprovementsPaise: model.accumulatedImprovementsPaise,
            totalCostBasisPaise: model.totalCostBasisPaise,
            improvements: model.improvements,
            grossSaleProceedsPaise: model.saleProceedsPaise,
            saleExpensesPaise: model.saleExpensesPaise || 0,
            realizedGainPaise: model.realizedGainPaise
          });
        }
      }

      if (model.status === 'OWNED_RENTED_OUT' && model.monthlyRentalIncomePaise > 0) {
        rentalProperties.push({
          propertyId: model.id,
          propertyName: model.name,
          propertyType: model.type,
          monthlyRentalIncomePaise: model.monthlyRentalIncomePaise,
          annualGrossRentalIncomePaise: model.annualRentalIncomePaise,
          annualMunicipalTaxPaise: model.annualMunicipalTaxPaise,
          linkedMortgageLoanId: model.linkedMortgageLoanId ?? null
        });
      }
    }

    realizedSales.sort((a, b) => a.saleDate.localeCompare(b.saleDate) || a.propertyId.localeCompare(b.propertyId));
    rentalProperties.sort((a, b) => a.propertyId.localeCompare(b.propertyId));

    return {
      financialYear: fy.financialYear,
      fyStartDate: fy.fyStartDate,
      fyEndDate: fy.fyEndDate,
      asOfDate: refDate,
      totalRealizedGainPaise: realizedSales.reduce((s, r) => s + r.realizedGainPaise, 0),
      realizedSales,
      totalAnnualGrossRentalPaise: rentalProperties.reduce((s, r) => s + r.annualGrossRentalIncomePaise, 0),
      totalAnnualMunicipalTaxPaise: rentalProperties.reduce((s, r) => s + r.annualMunicipalTaxPaise, 0),
      rentalProperties
    };
  }
}
