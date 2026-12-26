import {
  PropertyAsset,
  PropertyImprovement,
  PropertyLocation,
  PropertyStatus,
  PropertyType
} from '../domain/types';
import { ValidationError } from '../domain/errors';

export interface CreatePropertyData {
  name: string;
  type: PropertyType;
  location: PropertyLocation;
  purchaseDate: string;
  basePurchasePricePaise: number;
  stampDutyAndRegistrationPaise?: number;
  currentEstimatedValuePaise?: number | null;
  valuationDate?: string | null;
  linkedMortgageLoanId?: string | null;
  monthlyRentalIncomePaise?: number;
  annualMunicipalTaxPaise?: number;
  status?: PropertyStatus;
  saleDate?: string | null;
  saleProceedsPaise?: number | null;
  saleExpensesPaise?: number;
  notes?: string;
}

export interface UpdatePropertyData {
  name?: string;
  type?: PropertyType;
  location?: PropertyLocation;
  purchaseDate?: string;
  basePurchasePricePaise?: number;
  stampDutyAndRegistrationPaise?: number;
  currentEstimatedValuePaise?: number | null;
  valuationDate?: string | null;
  linkedMortgageLoanId?: string | null;
  monthlyRentalIncomePaise?: number;
  annualMunicipalTaxPaise?: number;
  status?: PropertyStatus;
  saleDate?: string | null;
  saleProceedsPaise?: number | null;
  saleExpensesPaise?: number;
  notes?: string;
}

export interface CreatePropertyImprovementData {
  propertyId: string;
  expenseDate: string;
  amountPaise: number;
  description: string;
  invoiceDocumentRef?: string;
}

export interface IPropertyRepository {
  createProperty(data: CreatePropertyData): PropertyAsset;
  findPropertyById(id: string): PropertyAsset | undefined;
  findAllProperties(): PropertyAsset[];
  updateProperty(id: string, patch: UpdatePropertyData): PropertyAsset | undefined;
  deleteProperty(id: string): boolean;

  createImprovement(data: CreatePropertyImprovementData): PropertyImprovement;
  findImprovementById(id: string): PropertyImprovement | undefined;
  findImprovementsByPropertyId(propertyId: string): PropertyImprovement[];
  deleteImprovement(id: string): boolean;
  deleteImprovementsByPropertyId(propertyId: string): number;
}

function normalizeLocation(loc: PropertyLocation): PropertyLocation {
  if (!loc || typeof loc.city !== 'string' || loc.city.trim() === '') {
    throw new ValidationError('Property location.city is required.');
  }
  return {
    city: loc.city.trim(),
    state: loc.state ? loc.state.trim() : undefined,
    pinCode: loc.pinCode ? loc.pinCode.trim() : undefined,
    surveyOrKhataNumber: loc.surveyOrKhataNumber ? loc.surveyOrKhataNumber.trim() : undefined
  };
}

export class InMemoryPropertyRepository implements IPropertyRepository {
  private readonly properties = new Map<string, PropertyAsset>();
  private readonly improvements = new Map<string, PropertyImprovement>();
  private propCounter = 1;
  private impCounter = 1;

  createProperty(data: CreatePropertyData): PropertyAsset {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Property name is required.');
    }
    if (!Number.isInteger(data.basePurchasePricePaise) || data.basePurchasePricePaise <= 0) {
      throw new ValidationError('Property basePurchasePricePaise must be a positive integer in paise.');
    }
    const stampDuty = data.stampDutyAndRegistrationPaise ?? 0;
    if (!Number.isInteger(stampDuty) || stampDuty < 0) {
      throw new ValidationError('Property stampDutyAndRegistrationPaise must be a non-negative integer in paise.');
    }
    if (
      data.currentEstimatedValuePaise !== undefined &&
      data.currentEstimatedValuePaise !== null &&
      (!Number.isInteger(data.currentEstimatedValuePaise) || data.currentEstimatedValuePaise <= 0)
    ) {
      throw new ValidationError('Property currentEstimatedValuePaise must be a positive integer in paise or null.');
    }
    const monthlyRent = data.monthlyRentalIncomePaise ?? 0;
    if (!Number.isInteger(monthlyRent) || monthlyRent < 0) {
      throw new ValidationError('Property monthlyRentalIncomePaise must be a non-negative integer in paise.');
    }
    const municipalTax = data.annualMunicipalTaxPaise ?? 0;
    if (!Number.isInteger(municipalTax) || municipalTax < 0) {
      throw new ValidationError('Property annualMunicipalTaxPaise must be a non-negative integer in paise.');
    }
    const saleExpenses = data.saleExpensesPaise ?? 0;
    if (!Number.isInteger(saleExpenses) || saleExpenses < 0) {
      throw new ValidationError('Property saleExpensesPaise must be a non-negative integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `prop_${this.propCounter++}`;
    const hasValuation =
      data.currentEstimatedValuePaise !== undefined && data.currentEstimatedValuePaise !== null;

    const prop: PropertyAsset = {
      id,
      name: data.name.trim(),
      type: data.type,
      location: normalizeLocation(data.location),
      purchaseDate: data.purchaseDate,
      basePurchasePricePaise: data.basePurchasePricePaise,
      stampDutyAndRegistrationPaise: stampDuty,
      currentEstimatedValuePaise: hasValuation ? data.currentEstimatedValuePaise! : null,
      valuationDate: hasValuation ? (data.valuationDate ?? now.slice(0, 10)) : null,
      linkedMortgageLoanId: 'linkedMortgageLoanId' in data ? data.linkedMortgageLoanId : null,
      monthlyRentalIncomePaise: monthlyRent,
      annualMunicipalTaxPaise: municipalTax,
      status: data.status || 'OWNED_SELF_OCCUPIED',
      saleDate: 'saleDate' in data ? data.saleDate : null,
      saleProceedsPaise: 'saleProceedsPaise' in data ? data.saleProceedsPaise : null,
      saleExpensesPaise: saleExpenses,
      notes: data.notes ? data.notes.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.properties.set(id, prop);
    return { ...prop, location: { ...prop.location } };
  }

  findPropertyById(id: string): PropertyAsset | undefined {
    const p = this.properties.get(id);
    return p ? { ...p, location: { ...p.location } } : undefined;
  }

  findAllProperties(): PropertyAsset[] {
    return Array.from(this.properties.values()).map(p => ({
      ...p,
      location: { ...p.location }
    }));
  }

  updateProperty(id: string, patch: UpdatePropertyData): PropertyAsset | undefined {
    const existing = this.properties.get(id);
    if (!existing) return undefined;

    if (patch.name !== undefined && patch.name.trim() === '') {
      throw new ValidationError('Property name cannot be empty.');
    }
    if (
      patch.basePurchasePricePaise !== undefined &&
      (!Number.isInteger(patch.basePurchasePricePaise) || patch.basePurchasePricePaise <= 0)
    ) {
      throw new ValidationError('Property basePurchasePricePaise must be a positive integer in paise.');
    }
    if (
      patch.stampDutyAndRegistrationPaise !== undefined &&
      (!Number.isInteger(patch.stampDutyAndRegistrationPaise) || patch.stampDutyAndRegistrationPaise < 0)
    ) {
      throw new ValidationError('Property stampDutyAndRegistrationPaise must be a non-negative integer in paise.');
    }
    if (
      patch.currentEstimatedValuePaise !== undefined &&
      patch.currentEstimatedValuePaise !== null &&
      (!Number.isInteger(patch.currentEstimatedValuePaise) || patch.currentEstimatedValuePaise <= 0)
    ) {
      throw new ValidationError('Property currentEstimatedValuePaise must be a positive integer in paise or null.');
    }
    if (
      patch.monthlyRentalIncomePaise !== undefined &&
      (!Number.isInteger(patch.monthlyRentalIncomePaise) || patch.monthlyRentalIncomePaise < 0)
    ) {
      throw new ValidationError('Property monthlyRentalIncomePaise must be a non-negative integer in paise.');
    }
    if (
      patch.annualMunicipalTaxPaise !== undefined &&
      (!Number.isInteger(patch.annualMunicipalTaxPaise) || patch.annualMunicipalTaxPaise < 0)
    ) {
      throw new ValidationError('Property annualMunicipalTaxPaise must be a non-negative integer in paise.');
    }
    if (
      patch.saleExpensesPaise !== undefined &&
      (!Number.isInteger(patch.saleExpensesPaise) || patch.saleExpensesPaise < 0)
    ) {
      throw new ValidationError('Property saleExpensesPaise must be a non-negative integer in paise.');
    }

    const now = new Date().toISOString();
    const nextEstVal =
      'currentEstimatedValuePaise' in patch
        ? (patch.currentEstimatedValuePaise ?? null)
        : existing.currentEstimatedValuePaise;
    const nextValDate =
      'valuationDate' in patch
        ? (patch.valuationDate ?? null)
        : ('currentEstimatedValuePaise' in patch
            ? (nextEstVal !== null ? now.slice(0, 10) : null)
            : existing.valuationDate);

    const updated: PropertyAsset = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      type: patch.type !== undefined ? patch.type : existing.type,
      location: patch.location !== undefined ? normalizeLocation(patch.location) : { ...existing.location },
      purchaseDate: patch.purchaseDate !== undefined ? patch.purchaseDate : existing.purchaseDate,
      basePurchasePricePaise:
        patch.basePurchasePricePaise !== undefined
          ? patch.basePurchasePricePaise
          : existing.basePurchasePricePaise,
      stampDutyAndRegistrationPaise:
        patch.stampDutyAndRegistrationPaise !== undefined
          ? patch.stampDutyAndRegistrationPaise
          : existing.stampDutyAndRegistrationPaise,
      currentEstimatedValuePaise: nextEstVal,
      valuationDate: nextValDate,
      linkedMortgageLoanId:
        'linkedMortgageLoanId' in patch ? patch.linkedMortgageLoanId : existing.linkedMortgageLoanId,
      monthlyRentalIncomePaise:
        patch.monthlyRentalIncomePaise !== undefined
          ? patch.monthlyRentalIncomePaise
          : existing.monthlyRentalIncomePaise,
      annualMunicipalTaxPaise:
        patch.annualMunicipalTaxPaise !== undefined
          ? patch.annualMunicipalTaxPaise
          : existing.annualMunicipalTaxPaise,
      status: patch.status !== undefined ? patch.status : existing.status,
      saleDate: 'saleDate' in patch ? patch.saleDate : existing.saleDate,
      saleProceedsPaise:
        'saleProceedsPaise' in patch ? patch.saleProceedsPaise : existing.saleProceedsPaise,
      saleExpensesPaise:
        patch.saleExpensesPaise !== undefined ? patch.saleExpensesPaise : existing.saleExpensesPaise,
      notes: patch.notes !== undefined ? (patch.notes ? patch.notes.trim() : undefined) : existing.notes,
      updatedAt: now
    };

    this.properties.set(id, updated);
    return { ...updated, location: { ...updated.location } };
  }

  deleteProperty(id: string): boolean {
    const deleted = this.properties.delete(id);
    if (deleted) {
      this.deleteImprovementsByPropertyId(id);
    }
    return deleted;
  }

  createImprovement(data: CreatePropertyImprovementData): PropertyImprovement {
    if (!data.description || data.description.trim() === '') {
      throw new ValidationError('Capital improvement description is required.');
    }
    if (!Number.isInteger(data.amountPaise) || data.amountPaise <= 0) {
      throw new ValidationError('Capital improvement amountPaise must be a positive integer in paise.');
    }
    const id = `imp_${this.impCounter++}`;
    const imp: PropertyImprovement = {
      id,
      propertyId: data.propertyId,
      expenseDate: data.expenseDate,
      amountPaise: data.amountPaise,
      description: data.description.trim(),
      invoiceDocumentRef: data.invoiceDocumentRef ? data.invoiceDocumentRef.trim() : undefined,
      createdAt: new Date().toISOString()
    };
    this.improvements.set(id, imp);
    return { ...imp };
  }

  findImprovementById(id: string): PropertyImprovement | undefined {
    const imp = this.improvements.get(id);
    return imp ? { ...imp } : undefined;
  }

  findImprovementsByPropertyId(propertyId: string): PropertyImprovement[] {
    return Array.from(this.improvements.values())
      .filter(i => i.propertyId === propertyId)
      .map(i => ({ ...i }));
  }

  deleteImprovement(id: string): boolean {
    return this.improvements.delete(id);
  }

  deleteImprovementsByPropertyId(propertyId: string): number {
    let count = 0;
    for (const [id, imp] of this.improvements.entries()) {
      if (imp.propertyId === propertyId) {
        this.improvements.delete(id);
        count++;
      }
    }
    return count;
  }
}
