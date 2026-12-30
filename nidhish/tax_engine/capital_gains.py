from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Optional

from nidhish.tax_engine.rules import DEFAULT_CAPITAL_GAINS_RULES, format_inr, get_rules, rupees

EQUITY_ASSET_CLASSES = frozenset({"EQUITY_STOCK", "MUTUAL_FUND", "ETF"})
GRANDFATHERING_CUTOFF = "2018-01-31"


@dataclass(frozen=True)
class ClassifiedTradeGain:
    sell_trade_id: str
    symbol: str
    asset_class: str
    buy_date: str
    sell_date: str
    holding_days: int
    classification: str  # "STCG_111A" | "LTCG_112A" | "STCG_SLAB" | "LTCG_OTHER" | "EXEMPT_SGB"
    raw_gain_paise: int
    taxable_gain_paise: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class HarvestingOpportunity:
    symbol: str
    lot_id: str
    holding_days: int
    action: str  # "HARVEST_TAX_FREE_LTCG" | "HARVEST_LOSS"
    estimated_gain_or_loss_paise: int
    estimated_tax_saving_paise: int
    note: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class CapitalGainsSummary:
    financial_year: str
    stcg_111a_gross_paise: int
    ltcg_112a_gross_paise: int
    stcg_slab_paise: int
    ltcg_other_paise: int
    ipo_listing_gains_paise: int
    net_stcg_111a_paise: int
    net_ltcg_112a_paise: int
    ltcg_112a_exemption_used_paise: int
    ltcg_112a_exemption_remaining_paise: int
    taxable_ltcg_112a_paise: int
    stcg_111a_tax_paise: int
    ltcg_112a_tax_paise: int
    ltcg_other_tax_paise: int
    total_special_rate_tax_paise: int
    carry_forward_stcl_paise: int
    carry_forward_ltcl_paise: int
    classified_trades: tuple[ClassifiedTradeGain, ...]
    harvesting_opportunities: tuple[HarvestingOpportunity, ...]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["classified_trades"] = [t.to_dict() for t in self.classified_trades]
        d["harvesting_opportunities"] = [h.to_dict() for h in self.harvesting_opportunities]
        return d


def apply_grandfathering_cost(
    buy_date: str,
    actual_cost_paise: int,
    fmv_2018_01_31_paise: Optional[int],
    sell_proceeds_paise: int,
) -> int:
    """Section 112A Jan 31, 2018 grandfathering cost basis rule."""
    if fmv_2018_01_31_paise is None or buy_date > GRANDFATHERING_CUTOFF:
        return actual_cost_paise
    capped_fmv = min(fmv_2018_01_31_paise, sell_proceeds_paise)
    return max(actual_cost_paise, capped_fmv)


def compute_capital_gains_from_telemetry(
    telemetry: dict[str, Any],
    financial_year: str = "FY 2025-26",
    current_prices_by_symbol: Optional[dict[str, int]] = None,
    fmv_2018_by_symbol: Optional[dict[str, int]] = None,
) -> CapitalGainsSummary:
    """Consume Vignesh's GET /api/v1/internal/cfo/investment-trades payload."""
    fy_rules = get_rules(financial_year)
    cg_rules = fy_rules.capital_gains or DEFAULT_CAPITAL_GAINS_RULES

    classified: list[ClassifiedTradeGain] = []
    stcg_111a = 0
    ltcg_112a = 0
    stcg_slab = 0
    ltcg_other = 0

    for trade in telemetry.get("realizedTrades", []):
        asset_class = str(trade.get("assetClass", "EQUITY_STOCK")).upper()
        holding_days = int(trade.get("holdingDays", 0))
        buy_date = str(trade.get("buyDate", ""))
        sell_date = str(trade.get("sellDate", ""))
        symbol = str(trade.get("symbol", ""))
        buy_cost = int(trade.get("buyCostBasisPaise", 0))
        sell_proceeds = int(trade.get("sellProceedsPaise", 0))
        raw_gain = int(trade.get("realizedPnlPaise", sell_proceeds - buy_cost))
        qty = int(trade.get("quantity", 1))

        # Apply Jan 31, 2018 grandfathering for pre-cutoff equity LTCG
        adj_gain = raw_gain
        if (
            asset_class in EQUITY_ASSET_CLASSES
            and holding_days >= cg_rules.equity_holding_threshold_days
            and fmv_2018_by_symbol
            and symbol in fmv_2018_by_symbol
            and buy_date <= GRANDFATHERING_CUTOFF
        ):
            cost_basis = apply_grandfathering_cost(
                buy_date, buy_cost, fmv_2018_by_symbol[symbol] * qty, sell_proceeds
            )
            adj_gain = sell_proceeds - cost_basis

        if asset_class == "SGB" and holding_days >= 365 * 8:
            cls = "EXEMPT_SGB"
            taxable_gain = 0
        elif asset_class in EQUITY_ASSET_CLASSES:
            if holding_days >= cg_rules.equity_holding_threshold_days:
                cls = "LTCG_112A"
                ltcg_112a += adj_gain
            else:
                cls = "STCG_111A"
                stcg_111a += adj_gain
            taxable_gain = adj_gain
        else:
            if holding_days >= cg_rules.debt_gold_holding_threshold_days:
                cls = "LTCG_OTHER"
                ltcg_other += adj_gain
            else:
                cls = "STCG_SLAB"
                stcg_slab += adj_gain
            taxable_gain = adj_gain

        classified.append(
            ClassifiedTradeGain(
                sell_trade_id=str(trade.get("sellTradeId", "")),
                symbol=symbol,
                asset_class=asset_class,
                buy_date=buy_date,
                sell_date=sell_date,
                holding_days=holding_days,
                classification=cls,
                raw_gain_paise=raw_gain,
                taxable_gain_paise=taxable_gain,
            )
        )

    # IPO listing-day flips (realized) are short-term equity gains u/s 111A
    ipo_gains = 0
    for ipo in telemetry.get("ipoListingEvents", []):
        gl = ipo.get("listingGainLossPaise")
        if ipo.get("status") == "ALLOTTED" and gl is not None and ipo.get("includeInRealized", False):
            ipo_gains += int(gl)
    stcg_111a += ipo_gains

    # Statutory loss set-off:
    # STCL offsets STCG_111A -> LTCG_112A -> LTCG_OTHER -> STCG_SLAB.
    # LTCL offsets LTCG_112A -> LTCG_OTHER only.
    net_stcg_111a = stcg_111a
    net_ltcg_112a = ltcg_112a
    net_ltcg_other = ltcg_other
    net_stcg_slab = stcg_slab
    cf_stcl = 0
    cf_ltcl = 0

    if net_stcg_111a < 0:
        loss = -net_stcg_111a
        net_stcg_111a = 0
        if net_ltcg_112a > 0:
            used = min(loss, net_ltcg_112a)
            net_ltcg_112a -= used
            loss -= used
        if loss > 0 and net_ltcg_other > 0:
            used = min(loss, net_ltcg_other)
            net_ltcg_other -= used
            loss -= used
        if loss > 0 and net_stcg_slab > 0:
            used = min(loss, net_stcg_slab)
            net_stcg_slab -= used
            loss -= used
        cf_stcl = loss

    if net_stcg_slab < 0:
        loss = -net_stcg_slab
        net_stcg_slab = 0
        if net_stcg_111a > 0:
            used = min(loss, net_stcg_111a)
            net_stcg_111a -= used
            loss -= used
        if loss > 0 and net_ltcg_112a > 0:
            used = min(loss, net_ltcg_112a)
            net_ltcg_112a -= used
            loss -= used
        if loss > 0 and net_ltcg_other > 0:
            used = min(loss, net_ltcg_other)
            net_ltcg_other -= used
            loss -= used
        cf_stcl += loss

    if net_ltcg_112a < 0:
        loss = -net_ltcg_112a
        net_ltcg_112a = 0
        if net_ltcg_other > 0:
            used = min(loss, net_ltcg_other)
            net_ltcg_other -= used
            loss -= used
        cf_ltcl = loss

    if net_ltcg_other < 0:
        loss = -net_ltcg_other
        net_ltcg_other = 0
        if net_ltcg_112a > 0:
            used = min(loss, net_ltcg_112a)
            net_ltcg_112a -= used
            loss -= used
        cf_ltcl += loss

    exemption_used = min(net_ltcg_112a, cg_rules.ltcg_112a_exemption_paise)
    exemption_remaining = max(0, cg_rules.ltcg_112a_exemption_paise - exemption_used)
    taxable_ltcg_112a = max(0, net_ltcg_112a - cg_rules.ltcg_112a_exemption_paise)

    stcg_tax = round(max(0, net_stcg_111a) * cg_rules.stcg_111a_rate_percent / 100.0)
    ltcg_112a_tax = round(taxable_ltcg_112a * cg_rules.ltcg_112a_rate_percent / 100.0)
    ltcg_other_tax = round(max(0, net_ltcg_other) * cg_rules.property_ltcg_without_indexation_rate_percent / 100.0)

    # Harvesting analyzer over openLots
    opportunities: list[HarvestingOpportunity] = []
    if current_prices_by_symbol:
        rem_quota = exemption_remaining
        for lot in telemetry.get("openLots", []):
            symbol = str(lot.get("symbol", ""))
            if symbol not in current_prices_by_symbol:
                continue
            qty = int(lot.get("remainingQuantity", 0))
            cost = int(lot.get("remainingCostBasisPaise", 0))
            holding_days = int(lot.get("holdingDays", 0))
            asset_class = str(lot.get("assetClass", "EQUITY_STOCK")).upper()
            mv = current_prices_by_symbol[symbol] * qty
            unrealized = mv - cost

            if asset_class in EQUITY_ASSET_CLASSES and holding_days >= cg_rules.equity_holding_threshold_days:
                if unrealized > 0 and rem_quota > 0:
                    harvest = min(unrealized, rem_quota)
                    saved = round(harvest * cg_rules.ltcg_112a_rate_percent / 100.0)
                    rem_quota -= harvest
                    opportunities.append(
                        HarvestingOpportunity(
                            symbol=symbol,
                            lot_id=str(lot.get("lotId", "")),
                            holding_days=holding_days,
                            action="HARVEST_TAX_FREE_LTCG",
                            estimated_gain_or_loss_paise=harvest,
                            estimated_tax_saving_paise=saved,
                            note=f"Book up to {format_inr(harvest)} LTCG tax-free under remaining ₹1.25L Sec 112A limit.",
                        )
                    )
            if unrealized < 0 and (net_stcg_111a > 0 or taxable_ltcg_112a > 0):
                rate = (
                    cg_rules.stcg_111a_rate_percent
                    if holding_days < cg_rules.equity_holding_threshold_days
                    else cg_rules.ltcg_112a_rate_percent
                )
                saved = round(abs(unrealized) * rate / 100.0)
                opportunities.append(
                    HarvestingOpportunity(
                        symbol=symbol,
                        lot_id=str(lot.get("lotId", "")),
                        holding_days=holding_days,
                        action="HARVEST_LOSS",
                        estimated_gain_or_loss_paise=unrealized,
                        estimated_tax_saving_paise=saved,
                        note=f"Realize {format_inr(abs(unrealized))} loss to offset capital gains this FY.",
                    )
                )

    return CapitalGainsSummary(
        financial_year=financial_year,
        stcg_111a_gross_paise=stcg_111a,
        ltcg_112a_gross_paise=ltcg_112a,
        stcg_slab_paise=net_stcg_slab,
        ltcg_other_paise=net_ltcg_other,
        ipo_listing_gains_paise=ipo_gains,
        net_stcg_111a_paise=net_stcg_111a,
        net_ltcg_112a_paise=net_ltcg_112a,
        ltcg_112a_exemption_used_paise=exemption_used,
        ltcg_112a_exemption_remaining_paise=exemption_remaining,
        taxable_ltcg_112a_paise=taxable_ltcg_112a,
        stcg_111a_tax_paise=stcg_tax,
        ltcg_112a_tax_paise=ltcg_112a_tax,
        ltcg_other_tax_paise=ltcg_other_tax,
        total_special_rate_tax_paise=stcg_tax + ltcg_112a_tax + ltcg_other_tax,
        carry_forward_stcl_paise=cf_stcl,
        carry_forward_ltcl_paise=cf_ltcl,
        classified_trades=tuple(classified),
        harvesting_opportunities=tuple(opportunities),
    )


def quick_capital_gains_estimate(
    stcg_111a_paise: int = 0,
    ltcg_112a_paise: int = 0,
    financial_year: str = "FY 2025-26",
) -> CapitalGainsSummary:
    trades = []
    if stcg_111a_paise:
        trades.append(
            {
                "sellTradeId": "sim_stcg",
                "symbol": "SIM_EQUITY",
                "assetClass": "EQUITY_STOCK",
                "buyDate": "2026-01-01",
                "sellDate": "2026-06-01",
                "holdingDays": 150,
                "quantity": 1,
                "buyCostBasisPaise": 0,
                "sellProceedsPaise": stcg_111a_paise,
                "realizedPnlPaise": stcg_111a_paise,
            }
        )
    if ltcg_112a_paise:
        trades.append(
            {
                "sellTradeId": "sim_ltcg",
                "symbol": "SIM_EQUITY",
                "assetClass": "EQUITY_STOCK",
                "buyDate": "2023-01-01",
                "sellDate": "2026-06-01",
                "holdingDays": 1246,
                "quantity": 1,
                "buyCostBasisPaise": 0,
                "sellProceedsPaise": ltcg_112a_paise,
                "realizedPnlPaise": ltcg_112a_paise,
            }
        )
    return compute_capital_gains_from_telemetry({"realizedTrades": trades}, financial_year=financial_year)
