import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { Server } from 'http';
import { createApp } from '../src/app';
import { computeFifoLotsForInstrument } from '../src/services/investment-fifo';
import { InvestmentInstrument, InvestmentTrade } from '../src/domain/types';
import { ValidationError } from '../src/domain/errors';

describe('Investment Portfolio, FIFO Lots & IPO Tracker (Milestone 6)', () => {
  describe('Deterministic FIFO Lot Accounting Engine', () => {
    const sampleStock: InvestmentInstrument = {
      id: 'inst_1',
      symbol: 'INFY',
      name: 'Infosys Ltd',
      assetClass: 'EQUITY_STOCK',
      lastMarketPricePaise: 180_000,
      priceUpdatedAt: '2026-12-26T10:00:00.000Z',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2026-12-26T10:00:00.000Z'
    };

    it('consumes oldest BUY lots strictly FIFO with proportional charges and exact holdingDays', () => {
      const trades: InvestmentTrade[] = [
        {
          id: 'invtx_1',
          instrumentId: 'inst_1',
          type: 'BUY',
          tradeDate: '2025-01-10',
          quantity: 10,
          pricePerUnitPaise: 140_000, // ₹1,400
          chargesPaise: 1_000,        // ₹10
          createdAt: '2025-01-10T00:00:00.000Z'
        },
        {
          id: 'invtx_2',
          instrumentId: 'inst_1',
          type: 'BUY',
          tradeDate: '2026-06-01',
          quantity: 10,
          pricePerUnitPaise: 160_000, // ₹1,600
          chargesPaise: 2_000,        // ₹20
          createdAt: '2026-06-01T00:00:00.000Z'
        },
        {
          id: 'invtx_3',
          instrumentId: 'inst_1',
          type: 'SELL',
          tradeDate: '2026-10-15',
          quantity: 15,               // Consumes all 10 of Lot 1 + 5 of Lot 2
          pricePerUnitPaise: 180_000, // ₹1,800
          chargesPaise: 3_000,        // ₹30 -> ₹20 on 10 shares, ₹10 on 5 shares
          createdAt: '2026-10-15T00:00:00.000Z'
        }
      ];

      const res = computeFifoLotsForInstrument(sampleStock, trades, '2026-12-26');
      assert.strictEqual(res.totalQuantity, 5);
      assert.strictEqual(res.realizedMatches.length, 2);

      // Match 1: 10 shares from Lot 1 (held 643 days -> LTCG candidate for Nidhish)
      const m1 = res.realizedMatches[0];
      assert.strictEqual(m1.buyLotId, 'invtx_1');
      assert.strictEqual(m1.quantity, 10);
      assert.strictEqual(m1.holdingDays, 643);
      assert.strictEqual(m1.buyCostBasisPaise, 1_401_000); // 10*140000 + 1000
      assert.strictEqual(m1.sellProceedsPaise, 1_798_000); // 10*180000 - 2000
      assert.strictEqual(m1.realizedPnlPaise, 397_000);

      // Match 2: 5 shares from Lot 2 (held 136 days -> STCG candidate for Nidhish)
      const m2 = res.realizedMatches[1];
      assert.strictEqual(m2.buyLotId, 'invtx_2');
      assert.strictEqual(m2.quantity, 5);
      assert.strictEqual(m2.holdingDays, 136);
      assert.strictEqual(m2.buyCostBasisPaise, 801_000);   // 5*160000 + 1000
      assert.strictEqual(m2.sellProceedsPaise, 899_000);   // 5*180000 - 1000
      assert.strictEqual(m2.realizedPnlPaise, 98_000);

      assert.strictEqual(res.realizedPnlPaise, 495_000);

      // Remaining: 5 shares of Lot 2 @ 801,000 paise cost basis -> avg 160,200 paise
      assert.strictEqual(res.lots[0].isFullyLiquidated, true);
      assert.strictEqual(res.lots[1].isFullyLiquidated, false);
      assert.strictEqual(res.lots[1].remainingQuantity, 5);
      assert.strictEqual(res.totalInvestedCostPaise, 801_000);
      assert.strictEqual(res.averageBuyPricePaise, 160_200);
    });

    it('handles fractional MF / Digital Gold quantities cleanly with zero floating-point drift', () => {
      const mf: InvestmentInstrument = {
        ...sampleStock,
        id: 'inst_2',
        symbol: 'PPFAS_FLEXI',
        name: 'Parag Parikh Flexi Cap Fund',
        assetClass: 'MUTUAL_FUND'
      };
      const trades: InvestmentTrade[] = [
        {
          id: 'invtx_1',
          instrumentId: 'inst_2',
          type: 'BUY',
          tradeDate: '2026-01-01',
          quantity: 12.3456,
          pricePerUnitPaise: 8_000, // ₹80.00 NAV
          chargesPaise: 0,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        {
          id: 'invtx_2',
          instrumentId: 'inst_2',
          type: 'BUY',
          tradeDate: '2026-02-01',
          quantity: 0.6544,
          pricePerUnitPaise: 8_500,
          chargesPaise: 0,
          createdAt: '2026-02-01T00:00:00.000Z'
        },
        {
          id: 'invtx_3',
          instrumentId: 'inst_2',
          type: 'SELL',
          tradeDate: '2026-06-01',
          quantity: 13,
          pricePerUnitPaise: 9_000,
          chargesPaise: 0,
          createdAt: '2026-06-01T00:00:00.000Z'
        }
      ];

      const res = computeFifoLotsForInstrument(mf, trades, '2026-12-26');
      assert.strictEqual(res.totalQuantity, 0);
      assert.strictEqual(res.lots[0].isFullyLiquidated, true);
      assert.strictEqual(res.lots[1].isFullyLiquidated, true);

      // Exact precision check: 100.5 + 0.333 - 50.833 === 50 (zero dust lots on full exit)
      const precisionTrades: InvestmentTrade[] = [
        { id: 'invtx_1', instrumentId: 'inst_2', type: 'BUY', tradeDate: '2026-01-01', quantity: 100.5, pricePerUnitPaise: 10_000, chargesPaise: 0, createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'invtx_2', instrumentId: 'inst_2', type: 'BUY', tradeDate: '2026-02-01', quantity: 0.333, pricePerUnitPaise: 10_000, chargesPaise: 0, createdAt: '2026-02-01T00:00:00.000Z' },
        { id: 'invtx_3', instrumentId: 'inst_2', type: 'SELL', tradeDate: '2026-03-01', quantity: 50.833, pricePerUnitPaise: 11_000, chargesPaise: 0, createdAt: '2026-03-01T00:00:00.000Z' }
      ];
      const partialRes = computeFifoLotsForInstrument(mf, precisionTrades, '2026-12-26');
      assert.strictEqual(partialRes.totalQuantity, 50);

      const fullExitRes = computeFifoLotsForInstrument(
        mf,
        [
          ...precisionTrades,
          { id: 'invtx_4', instrumentId: 'inst_2', type: 'SELL', tradeDate: '2026-04-01', quantity: 50, pricePerUnitPaise: 11_500, chargesPaise: 0, createdAt: '2026-04-01T00:00:00.000Z' }
        ],
        '2026-12-26'
      );
      assert.strictEqual(fullExitRes.totalQuantity, 0);
      assert.strictEqual(fullExitRes.lots.filter(l => !l.isFullyLiquidated).length, 0);
    });

    it('breaks same-day BUY/SELL ties deterministically by numeric sequence (invtx_2 before invtx_10)', () => {
      const sameDayTrades: InvestmentTrade[] = [
        {
          id: 'invtx_10',
          instrumentId: 'inst_1',
          type: 'BUY',
          tradeDate: '2026-08-15',
          quantity: 10,
          pricePerUnitPaise: 20_000, // ₹200
          chargesPaise: 0,
          createdAt: '2026-08-15T10:05:00.000Z'
        },
        {
          id: 'invtx_2',
          instrumentId: 'inst_1',
          type: 'BUY',
          tradeDate: '2026-08-15',
          quantity: 10,
          pricePerUnitPaise: 10_000, // ₹100 — created BEFORE invtx_10
          chargesPaise: 0,
          createdAt: '2026-08-15T09:15:00.000Z'
        },
        {
          id: 'invtx_11',
          instrumentId: 'inst_1',
          type: 'SELL',
          tradeDate: '2026-08-15',
          quantity: 10,
          pricePerUnitPaise: 25_000, // ₹250
          chargesPaise: 0,
          createdAt: '2026-08-15T14:00:00.000Z'
        }
      ];

      const res = computeFifoLotsForInstrument(sampleStock, sameDayTrades, '2026-12-26');
      assert.strictEqual(res.realizedMatches.length, 1);
      assert.strictEqual(res.realizedMatches[0].buyLotId, 'invtx_2');
      assert.strictEqual(res.realizedMatches[0].holdingDays, 0);
      assert.strictEqual(res.realizedPnlPaise, 150_000); // 10 * (250 - 100)
      assert.strictEqual(res.totalQuantity, 10);
      assert.strictEqual(res.averageBuyPricePaise, 20_000); // Remaining lot is invtx_10 @ ₹200
    });

    it('throws ValidationError on oversell attempt', () => {
      const trades: InvestmentTrade[] = [
        {
          id: 'invtx_1',
          instrumentId: 'inst_1',
          type: 'BUY',
          tradeDate: '2026-01-01',
          quantity: 5,
          pricePerUnitPaise: 100_000,
          chargesPaise: 0,
          createdAt: '2026-01-01T00:00:00.000Z'
        },
        {
          id: 'invtx_2',
          instrumentId: 'inst_1',
          type: 'SELL',
          tradeDate: '2026-02-01',
          quantity: 6,
          pricePerUnitPaise: 110_000,
          chargesPaise: 0,
          createdAt: '2026-02-01T00:00:00.000Z'
        }
      ];
      assert.throws(() => computeFifoLotsForInstrument(sampleStock, trades, '2026-12-26'), ValidationError);
    });
  });

  describe('Investments REST API, IPO Lifecycle, Net Worth & Tax Telemetry', () => {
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

    it('tracks multi-asset holdings, stale/unpriced invariant, price updates, FIFO sells, Net Worth, and tax telemetry', async () => {
      // 1. BUY stock WITHOUT market price -> must never invent a valuation
      const buy1Res = await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'RELIANCE',
          name: 'Reliance Industries Ltd',
          assetClass: 'EQUITY_STOCK',
          subCategory: 'LARGE_CAP',
          type: 'BUY',
          tradeDate: '2025-05-01',
          quantity: 10,
          pricePerUnitPaise: 120_000, // ₹1,200
          chargesPaise: 500
        })
      });
      assert.strictEqual(buy1Res.status, 201);
      const buy1: any = await buy1Res.json();

      const portUnpriced: any = await (
        await fetch(`${baseUrl}/api/investments/portfolio?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(portUnpriced.holdings.length, 1);
      assert.strictEqual(portUnpriced.holdings[0].hasMarketPrice, false);
      assert.strictEqual(portUnpriced.holdings[0].isPriceStale, true);
      assert.strictEqual(portUnpriced.holdings[0].currentValuePaise, 1_200_500);
      assert.strictEqual(portUnpriced.holdings[0].unrealizedPnlPaise, 0);
      assert.strictEqual(portUnpriced.summary.stalePriceCount, 1);

      // 2. Update live market price to ₹1,450 -> fresh price, positive unrealized P&L
      const priceRes = await fetch(`${baseUrl}/api/investments/instruments/${buy1.instrumentId}/price`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lastMarketPricePaise: 145_000,
          priceUpdatedAt: '2026-12-26T09:30:00.000Z'
        })
      });
      assert.strictEqual(priceRes.status, 200);

      // 3. Record partial SELL of 4 shares @ ₹1,400 on 2026-10-01 (in FY 2026-27)
      const sellRes = await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrumentId: buy1.instrumentId,
          type: 'SELL',
          tradeDate: '2026-10-01',
          quantity: 4,
          pricePerUnitPaise: 140_000,
          chargesPaise: 200
        })
      });
      assert.strictEqual(sellRes.status, 201);

      // 4. Add a Mutual Fund holding (fractional units) with fresh NAV
      const mfRes = await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'PPFAS_FLEXI',
          name: 'Parag Parikh Flexi Cap Fund',
          assetClass: 'MUTUAL_FUND',
          subCategory: 'FLEXI_CAP',
          lastMarketPricePaise: 8_500, // ₹85
          type: 'BUY',
          tradeDate: '2026-06-15',
          quantity: 100.5,
          pricePerUnitPaise: 8_000, // ₹80
          chargesPaise: 0
        })
      });
      assert.strictEqual(mfRes.status, 201);

      // 5. Reject oversell & deleting BUY trade that would break SELL
      const oversell = await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrumentId: buy1.instrumentId,
          type: 'SELL',
          tradeDate: '2026-11-01',
          quantity: 7, // only 6 remain!
          pricePerUnitPaise: 145_000
        })
      });
      assert.strictEqual(oversell.status, 400);

      const badDelBuy = await fetch(`${baseUrl}/api/investments/trades/${buy1.id}`, {
        method: 'DELETE'
      });
      assert.strictEqual(badDelBuy.status, 400);

      // 6. Verify Portfolio overview & Asset Allocation
      const portfolio: any = await (
        await fetch(`${baseUrl}/api/investments/portfolio?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(portfolio.summary.holdingsCount, 2);
      assert.strictEqual(portfolio.summary.allocation.length, 2);
      // Reliance: 6 shares @ ₹1,450 = 870,000 paise; MF: 100.5 @ ₹85 = 854,250 paise
      assert.strictEqual(portfolio.summary.totalCurrentValuePaise, 870_000 + 854_250);
      assert.ok(portfolio.summary.totalUnrealizedPnlPaise > 0);
      assert.ok(portfolio.summary.totalRealizedPnlPaise > 0);

      // 7. Verify Net Worth includes investments seamlessly
      const nw: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      assert.strictEqual(nw.investmentsCurrentValuePaise, 870_000 + 854_250);
      assert.strictEqual(nw.netWorthPaise, 870_000 + 854_250);

      // 8. Verify Nidhish Capital Gains Telemetry contract (/api/v1/internal/cfo/investment-trades)
      const tel: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/investment-trades?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(tel.financialYear, 'FY 2026-27');
      assert.strictEqual(tel.realizedTrades.length, 1);
      assert.strictEqual(tel.realizedTrades[0].symbol, 'RELIANCE');
      assert.strictEqual(tel.realizedTrades[0].holdingDays, 518); // 2025-05-01 -> 2026-10-01
      assert.strictEqual(tel.openLots.length, 2);

      // 9. Strict financial invariance: savings balance & ledger transactions untouched
      const hdfcAfter: any = await (await fetch(`${baseUrl}/api/accounts/${hdfcAccountId}`)).json();
      assert.strictEqual(hdfcAfter.balancePaise, 0);
      const ledgerTxs: any = await (await fetch(`${baseUrl}/api/transactions`)).json();
      assert.strictEqual(ledgerTxs.length, 0);
    });

    it('tracks IPO application lifecycle (APPLIED -> ALLOTTED -> listing gain/loss)', async () => {
      const ipoRes = await fetch(`${baseUrl}/api/investments/ipos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: 'Premier Energies Ltd',
          symbol: 'PREMIERENE',
          bidLotQuantity: 33,
          bidPricePaise: 45_000, // ₹450
          applicationDate: '2026-12-20',
          status: 'APPLIED'
        })
      });
      assert.strictEqual(ipoRes.status, 201);
      const ipo: any = await ipoRes.json();
      assert.strictEqual(ipo.totalBidAmountPaise, 1_485_000); // ₹14,850
      assert.strictEqual(ipo.listingGainLossPaise, null);

      const portBlocked: any = await (await fetch(`${baseUrl}/api/investments/portfolio`)).json();
      assert.strictEqual(portBlocked.summary.blockedIpoAmountPaise, 1_485_000);

      // Allotted & Listed at ₹990 (120% listing gain!)
      const updRes = await fetch(`${baseUrl}/api/investments/ipos/${ipo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'ALLOTTED',
          allottedQuantity: 33,
          listingDate: '2026-12-26',
          listingOpenPricePaise: 99_000
        })
      });
      assert.strictEqual(updRes.status, 200);
      const listed: any = await updRes.json();
      assert.strictEqual(listed.allottedAmountPaise, 1_485_000);
      assert.strictEqual(listed.listingGainLossPaise, (99_000 - 45_000) * 33);
      assert.strictEqual(listed.listingGainLossPercentBps, 12000); // +120.00%

      // Appears in Nidhish telemetry ipoListingEvents
      const tel: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/investment-trades?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(tel.ipoListingEvents.length, 1);
      assert.strictEqual(tel.ipoListingEvents[0].companyName, 'Premier Energies Ltd');

      // Delete IPO
      const delRes = await fetch(`${baseUrl}/api/investments/ipos/${ipo.id}`, { method: 'DELETE' });
      assert.strictEqual(delRes.status, 200);
    });

    it('handles multi-lot 200/270 FIFO sell, delete-restore integrity, invalid input zero-mutation, IPO non-double-counting, and read-only telemetry boundary', async () => {
      // 1. Invalid inputs return 400 with ZERO partial state mutation
      const invalidPayloads = [
        { symbol: 'BAD1', name: 'Bad Qty', assetClass: 'EQUITY_STOCK', type: 'BUY', tradeDate: '2026-05-01', quantity: 0, pricePerUnitPaise: 10_000 },
        { symbol: 'BAD2', name: 'Neg Qty', assetClass: 'EQUITY_STOCK', type: 'BUY', tradeDate: '2026-05-01', quantity: -5, pricePerUnitPaise: 10_000 },
        { symbol: 'BAD3', name: 'Zero Price', assetClass: 'EQUITY_STOCK', type: 'BUY', tradeDate: '2026-05-01', quantity: 5, pricePerUnitPaise: 0 },
        { symbol: 'BAD4', name: 'Bad Date', assetClass: 'EQUITY_STOCK', type: 'BUY', tradeDate: '2026-02-30', quantity: 5, pricePerUnitPaise: 10_000 },
        { symbol: 'BAD5', name: 'Sell Unknown', assetClass: 'EQUITY_STOCK', type: 'SELL', tradeDate: '2026-05-01', quantity: 5, pricePerUnitPaise: 10_000 }
      ];
      for (const bad of invalidPayloads) {
        const res = await fetch(`${baseUrl}/api/investments/trades`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bad)
        });
        assert.strictEqual(res.status, 400, `Expected 400 for ${bad.symbol}`);
      }
      const instsAfterBad: any = await (await fetch(`${baseUrl}/api/investments/instruments`)).json();
      assert.strictEqual(instsAfterBad.length, 0);

      // 2. Multi-lot FIFO sell: 135 @ ₹100 + 135 @ ₹200 = 270 units; sell 200 @ ₹250 -> 70 left from Lot 2
      const lot1: any = await (
        await fetch(`${baseUrl}/api/investments/trades`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: 'TCS',
            name: 'Tata Consultancy Services',
            assetClass: 'EQUITY_STOCK',
            lastMarketPricePaise: 25_000, // ₹250
            type: 'BUY',
            tradeDate: '2025-02-01',
            quantity: 135,
            pricePerUnitPaise: 10_000 // ₹100
          })
        })
      ).json();

      await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrumentId: lot1.instrumentId,
          type: 'BUY',
          tradeDate: '2026-03-01',
          quantity: 135,
          pricePerUnitPaise: 20_000 // ₹200
        })
      });

      const sell200: any = await (
        await fetch(`${baseUrl}/api/investments/trades`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instrumentId: lot1.instrumentId,
            type: 'SELL',
            tradeDate: '2026-10-01',
            quantity: 200,
            pricePerUnitPaise: 25_000 // ₹250
          })
        })
      ).json();

      const portAfterSell: any = await (
        await fetch(`${baseUrl}/api/investments/portfolio?asOfDate=2026-12-26`)
      ).json();
      const tcsHolding = portAfterSell.holdings.find((h: any) => h.instrument.symbol === 'TCS');
      assert.strictEqual(tcsHolding.totalQuantity, 70);
      assert.strictEqual(tcsHolding.averageBuyPricePaise, 20_000);
      assert.strictEqual(tcsHolding.totalInvestedCostPaise, 1_400_000);
      assert.strictEqual(tcsHolding.currentValuePaise, 1_750_000);
      assert.strictEqual(tcsHolding.unrealizedPnlPaise, 350_000);
      // Realized: 135*(250-100) + 65*(250-200) = 20,250 + 3,250 = ₹23,500 (2,350,000 paise)
      assert.strictEqual(tcsHolding.realizedPnlPaise, 2_350_000);

      // 3. Tax telemetry exports strictly read-only lot facts (zero hardcoded tax rate/payable fields)
      const tel: any = await (
        await fetch(`${baseUrl}/api/v1/internal/cfo/investment-trades?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(tel.realizedTrades.length, 2);
      for (const m of tel.realizedTrades) {
        assert.strictEqual('taxRate' in m, false);
        assert.strictEqual('taxPayable' in m, false);
        assert.strictEqual('stcgTax' in m, false);
        assert.strictEqual('ltcgTax' in m, false);
      }

      // 4. Delete integrity: deleting Lot 1 while SELL exists is blocked (400); deleting SELL restores 270 units
      const blockedDelLot1 = await fetch(`${baseUrl}/api/investments/trades/${lot1.id}`, { method: 'DELETE' });
      assert.strictEqual(blockedDelLot1.status, 400);

      const delSell = await fetch(`${baseUrl}/api/investments/trades/${sell200.id}`, { method: 'DELETE' });
      assert.strictEqual(delSell.status, 200);
      const portRestored: any = await (
        await fetch(`${baseUrl}/api/investments/portfolio?asOfDate=2026-12-26`)
      ).json();
      assert.strictEqual(portRestored.holdings[0].totalQuantity, 270);

      // 5. IPO non-double-counting in Net Worth: APPLIED & ALLOTTED IPO + matching Holding counted ONCE
      const ipo: any = await (
        await fetch(`${baseUrl}/api/investments/ipos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyName: 'NewCo Tech',
            symbol: 'NEWCO',
            bidLotQuantity: 30,
            bidPricePaise: 50_000, // ₹500
            applicationDate: '2026-12-10',
            status: 'APPLIED'
          })
        })
      ).json();

      // APPLIED IPO does not inflate Net Worth or touch savings balance
      const nwApplied: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      assert.strictEqual(nwApplied.investmentsCurrentValuePaise, 270 * 25_000);
      assert.strictEqual(nwApplied.liquidBalancePaise, 0);

      // Allotted IPO + recorded BUY holding: counted strictly ONCE (from Holding)
      await fetch(`${baseUrl}/api/investments/ipos/${ipo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'ALLOTTED',
          allottedQuantity: 30,
          listingDate: '2026-12-20',
          listingOpenPricePaise: 60_000
        })
      });
      await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'NEWCO',
          name: 'NewCo Tech',
          assetClass: 'EQUITY_STOCK',
          lastMarketPricePaise: 60_000, // ₹600
          type: 'BUY',
          tradeDate: '2026-12-20',
          quantity: 30,
          pricePerUnitPaise: 50_000
        })
      });

      const nwAllotted: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      const expectedTotalInv = 270 * 25_000 + 30 * 60_000;
      assert.strictEqual(nwAllotted.investmentsCurrentValuePaise, expectedTotalInv);
      assert.strictEqual(nwAllotted.netWorthPaise, expectedTotalInv);

      // PARTIALLY_ALLOTTED IPO + matching BUY holding: also counted strictly ONCE in Net Worth
      const partialIpo: any = await (
        await fetch(`${baseUrl}/api/investments/ipos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyName: 'PartialCo Ltd',
            symbol: 'PARTCO',
            bidLotQuantity: 40,
            bidPricePaise: 20_000, // ₹200
            applicationDate: '2026-12-12',
            status: 'PARTIALLY_ALLOTTED',
            allottedQuantity: 15,
            listingDate: '2026-12-22',
            listingOpenPricePaise: 25_000 // ₹250
          })
        })
      ).json();
      assert.strictEqual(partialIpo.status, 'PARTIALLY_ALLOTTED');

      await fetch(`${baseUrl}/api/investments/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'PARTCO',
          name: 'PartialCo Ltd',
          assetClass: 'EQUITY_STOCK',
          lastMarketPricePaise: 25_000,
          type: 'BUY',
          tradeDate: '2026-12-22',
          quantity: 15,
          pricePerUnitPaise: 20_000
        })
      });

      const nwPartial: any = await (await fetch(`${baseUrl}/api/net-worth?asOfDate=2026-12-26`)).json();
      const expectedWithPartial = expectedTotalInv + 15 * 25_000;
      assert.strictEqual(nwPartial.investmentsCurrentValuePaise, expectedWithPartial);
      assert.strictEqual(nwPartial.netWorthPaise, expectedWithPartial);

      // Final financial invariance check: savings balance and ledger transactions remain untouched
      const hdfcFinal: any = await (await fetch(`${baseUrl}/api/accounts/${hdfcAccountId}`)).json();
      assert.strictEqual(hdfcFinal.balancePaise, 0);
      const ledgerFinal: any = await (await fetch(`${baseUrl}/api/transactions`)).json();
      assert.strictEqual(ledgerFinal.length, 0);
    });
  });
});
