import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { Server } from 'http';
import { createApp } from '../src/app';
import { evaluatePropertyReadModel } from '../src/services/property-calculator';
import { PropertyAsset, PropertyImprovement } from '../src/domain/types';

describe('Real Estate & Plot Investments (Milestone 7)', () => {
  describe('Book Value vs. Market Value & Rental Yield Calculator', () => {
    const basePlot: PropertyAsset = {
      id: 'prop_1',
      name: 'Devanahalli Airport Plot #42',
      type: 'LAND_PLOT',
      location: { city: 'Bengaluru', state: 'Karnataka', surveyOrKhataNumber: 'SY-42/1A' },
      purchaseDate: '2022-04-15',
      basePurchasePricePaise: 500_000_000,         // ₹50,00,000
      stampDutyAndRegistrationPaise: 30_000_000,   // ₹3,00,000
      currentEstimatedValuePaise: null,
      valuationDate: null,
      linkedMortgageLoanId: null,
      monthlyRentalIncomePaise: 0,
      annualMunicipalTaxPaise: 500_000,            // ₹5,000
      status: 'OWNED_SELF_OCCUPIED',
      saleDate: null,
      saleProceedsPaise: null,
      saleExpensesPaise: 0,
      createdAt: '2022-04-15T00:00:00.000Z',
      updatedAt: '2022-04-15T00:00:00.000Z'
    };

    it('keeps unappraised property at documented Book Value (Cost Basis) with zero invented unrealized gain', () => {
      const improvements: PropertyImprovement[] = [
        {
          id: 'imp_1',
          propertyId: 'prop_1',
          expenseDate: '2023-06-01',
          amountPaise: 15_000_000, // ₹1,50,000 compound wall
          description: 'Compound wall construction',
          createdAt: '2023-06-01T00:00:00.000Z'
        },
        {
          id: 'imp_2',
          propertyId: 'prop_1',
          expenseDate: '2024-02-10',
          amountPaise: 5_000_000,  // ₹50,000 borewell
          description: 'Borewell drilling',
          createdAt: '2024-02-10T00:00:00.000Z'
        }
      ];

      const model = evaluatePropertyReadModel(basePlot, improvements, '2026-12-26');
      assert.strictEqual(model.accumulatedImprovementsPaise, 20_000_000);
      assert.strictEqual(model.totalCostBasisPaise, 550_000_000); // ₹55,00,000
      assert.strictEqual(model.hasMarketValuation, false);
      assert.strictEqual(model.effectiveCurrentValuePaise, 550_000_000);
      assert.strictEqual(model.unrealizedGainPaise, 0);
      assert.strictEqual(model.unrealizedGainPercentBps, 0);
      assert.strictEqual(model.realizedGainPaise, null);
    });

    it('computes unrealized gain and gross rental yield accurately on appraised rented property', () => {
      const rentedApt: PropertyAsset = {
        ...basePlot,
        id: 'prop_2',
        name: 'Brigade Gateway Apt 4B',
        type: 'RESIDENTIAL_APARTMENT',
        basePurchasePricePaise: 800_000_000,       // ₹80,00,000
        stampDutyAndRegistrationPaise: 50_000_000, // ₹5,00,000
        currentEstimatedValuePaise: 1_000_000_000, // ₹1,00,00,000
        valuationDate: '2026-12-01',
        monthlyRentalIncomePaise: 3_500_000,       // ₹35,000 / mo -> ₹4,20,000 / yr
        status: 'OWNED_RENTED_OUT'
      };

      const model = evaluatePropertyReadModel(rentedApt, [], '2026-12-26');
      assert.strictEqual(model.totalCostBasisPaise, 850_000_000);
      assert.strictEqual(model.hasMarketValuation, true);
      assert.strictEqual(model.effectiveCurrentValuePaise, 1_000_000_000);
      assert.strictEqual(model.unrealizedGainPaise, 150_000_000);
      assert.strictEqual(model.unrealizedGainPercentBps, 1765); // 15/85 = 17.65%
      assert.strictEqual(model.annualRentalIncomePaise, 42_000_000);
      assert.strictEqual(model.grossRentalYieldBps, 420); // 4.20% gross yield
      assert.strictEqual(model.isValuationStale, false); // 25 days old <= 365
    });

    it('breaks same-day improvement ties by numeric sequence (imp_2 before imp_10), guards zero-value yield, and flags stale valuations', () => {
      const sameDayImps: PropertyImprovement[] = [
        {
          id: 'imp_10',
          propertyId: 'prop_1',
          expenseDate: '2024-06-15',
          amountPaise: 2_000_000,
          description: 'Second improvement same day',
          createdAt: '2024-06-15T11:00:00.000Z'
        },
        {
          id: 'imp_2',
          propertyId: 'prop_1',
          expenseDate: '2024-06-15',
          amountPaise: 3_000_000,
          description: 'First improvement same day',
          createdAt: '2024-06-15T09:00:00.000Z'
        }
      ];

      const staleProp: PropertyAsset = {
        ...basePlot,
        currentEstimatedValuePaise: 600_000_000,
        valuationDate: '2025-01-01', // > 365 days before 2026-12-26
        linkedMortgageLoanId: 'loan_future_1'
      };
      const staleModel = evaluatePropertyReadModel(staleProp, sameDayImps, '2026-12-26');
      assert.strictEqual(staleModel.improvements[0].id, 'imp_2');
      assert.strictEqual(staleModel.improvements[1].id, 'imp_10');
      assert.strictEqual(staleModel.isValuationStale, true);
      assert.strictEqual(staleModel.linkedMortgageLoanId, 'loan_future_1');
      assert.strictEqual(staleModel.effectiveCurrentValuePaise, 600_000_000);

      // Zero effective value (SOLD) guards grossRentalYieldBps cleanly (0, never NaN/Infinity)
      const soldRented: PropertyAsset = {
        ...basePlot,
        status: 'SOLD',
        monthlyRentalIncomePaise: 2_500_000,
        saleDate: '2026-10-01',
        saleProceedsPaise: 600_000_000
      };
      const soldModel = evaluatePropertyReadModel(soldRented, [], '2026-12-26');
      assert.strictEqual(soldModel.effectiveCurrentValuePaise, 0);
      assert.strictEqual(soldModel.annualRentalIncomePaise, 0);
      assert.strictEqual(soldModel.grossRentalYieldBps, 0);
      assert.strictEqual(Number.isFinite(soldModel.grossRentalYieldBps), true);
      assert.strictEqual(soldModel.isValuationStale, false);
    });
  });

  describe('Properties REST API, Improvements, Sale, Net Worth & Tax Telemetry', () => {
    let server: Server;
    let baseUrl: string;
    let hdfcAccountId: string;

    beforeEach(async () => {
      const created = createApp();
      hdfcAccountId = created.ledgerService.getAccounts().find(a => a.name === 'HDFC Savings')!.id;
      await new Promise<void>(resolve => {
        server = created.app.listen(0, () => {
          const addr = server.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          baseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>(resolve => server.close(() => resolve()));
    });

    it('supports full property CRUD, capital improvements, valuation updates, rental yield, Net Worth, and sale telemetry', async () => {
      // 1. Create unappraised Plot
      const createPlotRes = await fetch(`${baseUrl}/api/properties?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Devanahalli Plot #42',
          type: 'LAND_PLOT',
          location: { city: 'Bengaluru', state: 'Karnataka', surveyOrKhataNumber: 'SY-42/1A' },
          purchaseDate: '2023-05-10',
          basePurchasePricePaise: 400_000_000,       // ₹40L
          stampDutyAndRegistrationPaise: 25_000_000, // ₹2.5L
          annualMunicipalTaxPaise: 300_000,          // ₹3,000
          status: 'OWNED_SELF_OCCUPIED'
        })
      });
      assert.strictEqual(createPlotRes.status, 201);
      const plot: any = await createPlotRes.json();
      assert.strictEqual(plot.totalCostBasisPaise, 425_000_000);
      assert.strictEqual(plot.hasMarketValuation, false);
      assert.strictEqual(plot.unrealizedGainPaise, 0);

      // 2. Add Capital Improvements & verify delete before sale -> Book Value updates immediately
      const impRes = await fetch(`${baseUrl}/api/properties/${plot.id}/improvements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expenseDate: '2024-03-15',
          amountPaise: 25_000_000, // ₹2.5L
          description: 'Compound wall & gate construction',
          invoiceDocumentRef: 'INV-2024-088'
        })
      });
      assert.strictEqual(impRes.status, 201);
      const imp: any = await impRes.json();

      const tempImp: any = await (
        await fetch(`${baseUrl}/api/properties/${plot.id}/improvements`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expenseDate: '2024-05-01',
            amountPaise: 5_000_000,
            description: 'Temporary shed'
          })
        })
      ).json();
      const delTempImp = await fetch(`${baseUrl}/api/properties/${plot.id}/improvements/${tempImp.id}`, {
        method: 'DELETE'
      });
      assert.strictEqual(delTempImp.status, 200);

      // Reject improvement before purchaseDate
      const badImp = await fetch(`${baseUrl}/api/properties/${plot.id}/improvements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expenseDate: '2022-01-01',
          amountPaise: 100_000,
          description: 'Pre-purchase expense'
        })
      });
      assert.strictEqual(badImp.status, 400);

      // 3. Update manual estimated market valuation -> ₹60L
      const valRes = await fetch(`${baseUrl}/api/properties/${plot.id}/valuation?asOfDate=2026-12-26`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentEstimatedValuePaise: 600_000_000,
          valuationDate: '2026-12-20'
        })
      });
      assert.strictEqual(valRes.status, 200);
      const appraisedPlot: any = await valRes.json();
      assert.strictEqual(appraisedPlot.totalCostBasisPaise, 450_000_000);
      assert.strictEqual(appraisedPlot.effectiveCurrentValuePaise, 600_000_000);
      assert.strictEqual(appraisedPlot.unrealizedGainPaise, 150_000_000);

      // 4. Create Rented Apartment
      const aptRes = await fetch(`${baseUrl}/api/properties?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Indiranagar Apartment',
          type: 'RESIDENTIAL_APARTMENT',
          location: { city: 'Bengaluru', state: 'Karnataka' },
          purchaseDate: '2021-01-15',
          basePurchasePricePaise: 700_000_000,       // ₹70L
          stampDutyAndRegistrationPaise: 40_000_000, // ₹4L
          currentEstimatedValuePaise: 900_000_000,   // ₹90L
          monthlyRentalIncomePaise: 3_000_000,       // ₹30,000 / mo
          annualMunicipalTaxPaise: 1_200_000,        // ₹12,000 / yr
          status: 'OWNED_RENTED_OUT'
        })
      });
      assert.strictEqual(aptRes.status, 201);
      const apt: any = await aptRes.json();

      // 5. Strict Invariant: Unrealized paper gains NEVER enter realizedSales telemetry
      const telBeforeSale: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/real-estate-trades?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(telBeforeSale.financialYear, 'FY 2026-27');
      assert.strictEqual(telBeforeSale.realizedSales.length, 0);
      assert.strictEqual(telBeforeSale.rentalProperties.length, 1);
      assert.strictEqual(telBeforeSale.totalAnnualGrossRentalPaise, 36_000_000);
      assert.strictEqual(telBeforeSale.totalAnnualMunicipalTaxPaise, 1_200_000);

      // 6. Net Worth includes both owned properties (₹60L + ₹90L = ₹1.5Cr)
      const nwOwned: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      assert.strictEqual(nwOwned.propertyCurrentValuePaise, 1_500_000_000);
      assert.strictEqual(nwOwned.netWorthPaise, 1_500_000_000);

      // 7. Record Sale of Plot on 2026-11-01 for ₹65L with ₹1L brokerage -> Realized Gain = 65L - 1L - 45L = ₹19L
      const badSaleDate = await fetch(`${baseUrl}/api/properties/${plot.id}/sell`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleDate: '2024-01-01', // Before improvement on 2024-03-15!
          saleProceedsPaise: 650_000_000
        })
      });
      assert.strictEqual(badSaleDate.status, 400);

      const sellRes = await fetch(`${baseUrl}/api/properties/${plot.id}/sell?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleDate: '2026-11-01',
          saleProceedsPaise: 650_000_000,
          saleExpensesPaise: 10_000_000
        })
      });
      assert.strictEqual(sellRes.status, 200);
      const soldPlot: any = await sellRes.json();
      assert.strictEqual(soldPlot.status, 'SOLD');
      assert.strictEqual(soldPlot.effectiveCurrentValuePaise, 0);
      assert.strictEqual(soldPlot.realizedGainPaise, 190_000_000);

      // Cannot re-appraise a SOLD property
      const badValSold = await fetch(`${baseUrl}/api/properties/${plot.id}/valuation`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentEstimatedValuePaise: 700_000_000 })
      });
      assert.strictEqual(badValSold.status, 400);

      // 8. After sale, Net Worth drops sold plot (only ₹90L apartment remains)
      const nwAfterSale: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      assert.strictEqual(nwAfterSale.propertyCurrentValuePaise, 900_000_000);

      // 9. Tax telemetry now exports realized sale with full improvement trail and ZERO hardcoded tax math
      const telAfterSale: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/real-estate-trades?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(telAfterSale.realizedSales.length, 1);
      const sale = telAfterSale.realizedSales[0];
      assert.strictEqual(sale.totalCostBasisPaise, 450_000_000);
      assert.strictEqual(sale.improvements.length, 1);
      assert.strictEqual(sale.improvements[0].id, imp.id);
      assert.strictEqual(sale.realizedGainPaise, 190_000_000);
      assert.strictEqual('section54Exemption' in sale, false);
      assert.strictEqual('taxPayable' in sale, false);
      assert.strictEqual('tds194IA' in sale, false);

      // 10. Audit trail lock: adding or deleting improvements on a SOLD property is blocked (400)
      const blockedAddImp = await fetch(`${baseUrl}/api/properties/${plot.id}/improvements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expenseDate: '2026-10-01',
          amountPaise: 1_000_000,
          description: 'Post-sale edit attempt'
        })
      });
      assert.strictEqual(blockedAddImp.status, 400);

      const blockedDelImp = await fetch(`${baseUrl}/api/properties/${plot.id}/improvements/${imp.id}`, {
        method: 'DELETE'
      });
      assert.strictEqual(blockedDelImp.status, 400);

      // 10b. Explicit 0 PATCH clears monthlyRentalIncomePaise cleanly, and selling a RENTED OUT property drops annual rental KPI to 0
      const zeroRentRes = await fetch(`${baseUrl}/api/properties/${apt.id}?asOfDate=2026-12-26`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthlyRentalIncomePaise: 0 })
      });
      assert.strictEqual(zeroRentRes.status, 200);
      const zeroRentApt: any = await zeroRentRes.json();
      assert.strictEqual(zeroRentApt.monthlyRentalIncomePaise, 0);
      assert.strictEqual(zeroRentApt.annualRentalIncomePaise, 0);

      // Restore rent before selling so we verify RENTED OUT -> SOLD immediately drops portfolio Projected Annual Rent to 0
      const restoreRentRes = await fetch(`${baseUrl}/api/properties/${apt.id}?asOfDate=2026-12-26`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthlyRentalIncomePaise: 3_000_000 })
      });
      assert.strictEqual(restoreRentRes.status, 200);
      const overviewBeforeAptSale: any = await (await fetch(`${baseUrl}/api/properties?asOfDate=2026-12-26`)).json();
      assert.strictEqual(overviewBeforeAptSale.summary.totalAnnualRentalPaise, 36_000_000);
      assert.strictEqual(overviewBeforeAptSale.summary.rentedCount, 1);

      const sellAptRes = await fetch(`${baseUrl}/api/properties/${apt.id}/sell?asOfDate=2026-12-26`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleDate: '2026-12-15',
          saleProceedsPaise: 950_000_000,
          saleExpensesPaise: 0
        })
      });
      assert.strictEqual(sellAptRes.status, 200);
      const soldApt: any = await sellAptRes.json();
      assert.strictEqual(soldApt.annualRentalIncomePaise, 0);
      const overviewAfterAptSale: any = await (await fetch(`${baseUrl}/api/properties?asOfDate=2026-12-26`)).json();
      assert.strictEqual(overviewAfterAptSale.summary.totalAnnualRentalPaise, 0);
      assert.strictEqual(overviewAfterAptSale.summary.totalMonthlyRentalPaise, 0);
      assert.strictEqual(overviewAfterAptSale.summary.rentedCount, 0);
      const telAfterAptSale: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/real-estate-trades?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(telAfterAptSale.totalAnnualGrossRentalPaise, 0);
      assert.strictEqual(telAfterAptSale.rentalProperties.length, 0);

      // Delete properties cleanly
      const delProp1 = await fetch(`${baseUrl}/api/properties/${plot.id}`, { method: 'DELETE' });
      assert.strictEqual(delProp1.status, 200);
      const delProp2 = await fetch(`${baseUrl}/api/properties/${apt.id}`, { method: 'DELETE' });
      assert.strictEqual(delProp2.status, 200);

      // 11. Strict financial invariance: savings balance & ledger transactions completely untouched
      const hdfcAfter: any = await (await fetch(`${baseUrl}/api/accounts/${hdfcAccountId}`)).json();
      assert.strictEqual(hdfcAfter.balancePaise, 0);
      const txsAfter: any = await (await fetch(`${baseUrl}/api/transactions`)).json();
      assert.strictEqual(txsAfter.length, 0);
    });
  });
});
