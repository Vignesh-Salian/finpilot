from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Optional

from nidhish.tax_engine.calculator import calculate_slab_tax, compute_rebate_87a
from nidhish.tax_engine.capital_gains import CapitalGainsSummary, compute_capital_gains_from_telemetry
from nidhish.tax_engine.deposits_loans import (
    DepositTaxSummary,
    LoanTaxReliefSummary,
    compute_deposit_tax_from_telemetry,
    compute_loan_relief_from_telemetry,
)
from nidhish.tax_engine.real_estate import RealEstateTaxSummary, compute_real_estate_tax_from_telemetry
from nidhish.tax_engine.rules import (
    DEFAULT_DEDUCTION_LIMITS,
    RegimeRule,
    get_old_regime_rule_for_age,
    get_rules,
    rupees,
)
from nidhish.tax_engine.tds_reconciler import TdsReconciliationReport, TdsReconciler


@dataclass(frozen=True)
class FiveHeadIncomeInput:
    salary_gross_paise: int = 0
    business_professional_gross_paise: int = 0
    use_presumptive_44ada: bool = True
    house_property_rental_income_paise: int = 0
    house_property_municipal_tax_paise: int = 0
    savings_interest_paise: int = 0
    dividend_income_paise: int = 0
    other_income_paise: int = 0
    deduction_80c_other_paise: int = 0
    deduction_80d_self_paise: int = 0
    deduction_80d_parents_paise: int = 0
    deduction_80ccd1b_nps_paise: int = 0
    deduction_80g_paise: int = 0
    hra_exemption_paise: int = 0
    is_salaried: bool = True
    is_senior_citizen: bool = False
    is_super_senior_citizen: bool = False
    parents_senior_citizen: bool = False
    form_16_tds_paise: int = 0
    form_26as_tds_paise: int = 0
    ais_reported_tds_paise: int = 0
    advance_tax_paid_paise: int = 0
    self_assessment_tax_paid_paise: int = 0


@dataclass(frozen=True)
class RegimeStatutoryBreakdown:
    regime: str
    normal_gross_income_paise: int
    total_deductions_paise: int
    normal_taxable_income_paise: int
    slab_tax_paise: int
    rebate_87a_paise: int
    special_rate_tax_paise: int
    tax_before_surcharge_paise: int
    surcharge_paise: int
    marginal_relief_paise: int
    cess_paise: int
    total_tax_paise: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class AdvanceTaxInstallment:
    installment: str
    due_date: str
    cumulative_pct: int
    cumulative_required_paise: int
    paid_so_far_paise: int
    shortfall_paise: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class StatutoryTaxReport:
    financial_year: str
    assessment_year: str
    tax_year_label: str
    act_reference: str
    source_citation: str
    rule_version: str
    income_heads_paise: dict[str, int]
    deductions_breakdown_old_paise: dict[str, int]
    new_regime: RegimeStatutoryBreakdown
    old_regime: RegimeStatutoryBreakdown
    recommended_regime: str
    tax_savings_paise: int
    breakeven_deductions_paise: int
    capital_gains: CapitalGainsSummary
    real_estate: RealEstateTaxSummary
    deposits: DepositTaxSummary
    loans: LoanTaxReliefSummary
    tds_reconciliation: TdsReconciliationReport
    net_tax_payable_paise: int
    estimated_refund_paise: int
    accrued_tax_provision_paise: int
    advance_tax_applicable: bool
    advance_tax_schedule: tuple[AdvanceTaxInstallment, ...]
    interest_234b_estimate_paise: int
    interest_234c_estimate_paise: int = 0
    advance_tax_exemption_note: str = ""
    disclaimer: str = (
        "FinPilot provides tax calculations, estimates, and reports for educational guidance and CA discussion only. "
        "It is NOT a licensed Chartered Accountant or legal professional."
    )

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["new_regime"] = self.new_regime.to_dict()
        d["old_regime"] = self.old_regime.to_dict()
        d["capital_gains"] = self.capital_gains.to_dict()
        d["real_estate"] = self.real_estate.to_dict()
        d["deposits"] = self.deposits.to_dict()
        d["loans"] = self.loans.to_dict()
        d["tds_reconciliation"] = self.tds_reconciliation.to_dict()
        d["advance_tax_schedule"] = [i.to_dict() for i in self.advance_tax_schedule]
        return d

    def to_itr_prefill_json(self) -> dict[str, Any]:
        chapter_via_paise = (
            self.deductions_breakdown_old_paise.get("sec_80c", 0)
            + self.deductions_breakdown_old_paise.get("sec_80d", 0)
            + self.deductions_breakdown_old_paise.get("sec_80ccd1b", 0)
            + self.deductions_breakdown_old_paise.get("sec_80e", 0)
            + self.deductions_breakdown_old_paise.get("sec_80g", 0)
            + self.deductions_breakdown_old_paise.get("sec_80tta_ttb", 0)
        )
        return {
            "schema_version": "finpilot-itr-prefill-v1",
            "financial_year": self.financial_year,
            "assessment_year": self.assessment_year,
            "tax_year_label": self.tax_year_label,
            "recommended_regime": self.recommended_regime,
            "part_b_ti_total_income": {
                "salaries_paise": self.income_heads_paise["salary"],
                "salary_standard_deduction_old_paise": self.deductions_breakdown_old_paise.get("standard_deduction", 0),
                "house_property_paise": self.income_heads_paise["house_property"],
                "business_profession_paise": self.income_heads_paise["business_profession"],
                "capital_gains_stcg_111a_paise": self.capital_gains.net_stcg_111a_paise,
                "capital_gains_ltcg_112a_paise": self.capital_gains.taxable_ltcg_112a_paise,
                "other_sources_paise": self.income_heads_paise["other_sources"],
                "chapter_via_deductions_old_paise": chapter_via_paise,
            },
            "part_b_tti_tax_computation": {
                "total_tax_liability_paise": (
                    self.new_regime.total_tax_paise
                    if self.recommended_regime == "NEW"
                    else self.old_regime.total_tax_paise
                ),
                "verified_tds_credit_paise": self.tds_reconciliation.verified_tds_credit_paise,
                "advance_tax_paid_paise": self.tds_reconciliation.advance_tax_paid_paise,
                "net_tax_payable_paise": self.net_tax_payable_paise,
                "estimated_refund_paise": self.estimated_refund_paise,
            },
            "rule_provenance": {
                "source_citation": self.source_citation,
                "act_reference": self.act_reference,
                "rule_version": self.rule_version,
            },
            "disclaimer": self.disclaimer,
        }


def compute_surcharge_with_marginal_relief(
    total_income_paise: int,
    base_tax_paise: int,
    rule: RegimeRule,
    *,
    equity_cg_tax_paise: int = 0,
    special_rate_tax_paise: int = 0,
    special_income_paise: int = 0,
) -> tuple[int, int]:
    """Compute statutory surcharge (capping Sec 111A/112A equity CG at 15%) and marginal relief."""
    rate = 0.0
    threshold = 0
    for s in rule.surcharge_slabs:
        if total_income_paise > s.lower_limit_paise and (
            s.upper_limit_paise is None or total_income_paise <= s.upper_limit_paise
        ):
            rate = s.rate_percent
            threshold = s.lower_limit_paise
            break
    if rate <= 0.0 or threshold == 0:
        return 0, 0

    # Statutory cap: surcharge on Sec 111A / Sec 112A equity capital gains tax is capped at 15%
    eq_tax = min(max(0, equity_cg_tax_paise), max(0, base_tax_paise))
    non_eq_tax = max(0, base_tax_paise - eq_tax)
    eq_rate = min(rate, 15.0)
    raw_surcharge = round(non_eq_tax * rate / 100.0) + round(eq_tax * eq_rate / 100.0)

    prev_rate = 0.0
    for s in rule.surcharge_slabs:
        if s.upper_limit_paise == threshold:
            prev_rate = s.rate_percent
            break

    # Include special-rate tax properly when computing tax + surcharge at the threshold
    if special_income_paise > 0:
        normal_at_threshold = max(0, threshold - special_income_paise)
        slab_at_threshold = calculate_slab_tax(normal_at_threshold, rule)
        scale = min(1.0, threshold / special_income_paise) if special_income_paise > threshold else 1.0
        eq_tax_at_threshold = round(eq_tax * scale)
        other_special_at_threshold = round(max(0, special_rate_tax_paise - eq_tax) * scale)
        non_eq_at_threshold = slab_at_threshold + other_special_at_threshold
        tax_at_threshold = non_eq_at_threshold + eq_tax_at_threshold
        surcharge_at_threshold = (
            round(non_eq_at_threshold * prev_rate / 100.0)
            + round(eq_tax_at_threshold * min(prev_rate, 15.0) / 100.0)
        )
    else:
        tax_at_threshold = calculate_slab_tax(threshold, rule)
        surcharge_at_threshold = round(tax_at_threshold * prev_rate / 100.0)

    tax_plus_surcharge_at_threshold = tax_at_threshold + surcharge_at_threshold
    excess_income = total_income_paise - threshold
    max_payable = tax_plus_surcharge_at_threshold + excess_income
    actual_payable = base_tax_paise + raw_surcharge
    marginal_relief = max(0, actual_payable - max_payable)
    return raw_surcharge - marginal_relief, marginal_relief


def _compute_single_regime(
    normal_gross_paise: int,
    deductions_paise: int,
    special_rate_tax_paise: int,
    special_income_paise: int,
    rule: RegimeRule,
    equity_cg_tax_paise: int = 0,
) -> RegimeStatutoryBreakdown:
    taxable_normal = max(0, normal_gross_paise - deductions_paise)
    slab_tax = calculate_slab_tax(taxable_normal, rule)
    total_taxable_income = taxable_normal + special_income_paise

    # Statutory Sec 87A / Act 2025 Sec 156 rule:
    # 1. Test eligibility against TOTAL taxable income (normal slab income + capital gains)
    #    for both New Regime (₹12L limit, with marginal relief) and Old Regime (₹5L limit).
    # 2. Rebate applies ONLY against normal slab tax (`slab_tax`) and NEVER offsets
    #    special-rate capital gains tax (Sec 111A / Sec 112A).
    rebate = compute_rebate_87a(total_taxable_income, slab_tax, rule)

    tax_after_rebate = slab_tax - rebate
    tax_before_surcharge = tax_after_rebate + special_rate_tax_paise
    surcharge, marginal_relief = compute_surcharge_with_marginal_relief(
        taxable_normal + special_income_paise,
        tax_before_surcharge,
        rule,
        equity_cg_tax_paise=equity_cg_tax_paise,
        special_rate_tax_paise=special_rate_tax_paise,
        special_income_paise=special_income_paise,
    )
    cess = round((tax_before_surcharge + surcharge) * rule.cess_percent / 100.0)
    total_tax = tax_before_surcharge + surcharge + cess

    return RegimeStatutoryBreakdown(
        regime=rule.regime_name,
        normal_gross_income_paise=normal_gross_paise,
        total_deductions_paise=deductions_paise,
        normal_taxable_income_paise=taxable_normal,
        slab_tax_paise=slab_tax,
        rebate_87a_paise=rebate,
        special_rate_tax_paise=special_rate_tax_paise,
        tax_before_surcharge_paise=tax_before_surcharge,
        surcharge_paise=surcharge,
        marginal_relief_paise=marginal_relief,
        cess_paise=cess,
        total_tax_paise=total_tax,
    )


def find_breakeven_deductions(
    normal_gross_paise: int,
    financial_year: str = "FY 2025-26",
    is_salaried: bool = True,
) -> int:
    """Binary search the minimum Old Regime extra deductions where Old <= New."""
    fy_rules = get_rules(financial_year)
    new_std = fy_rules.new_regime.standard_deduction_paise if is_salaried else 0
    old_std = fy_rules.old_regime.standard_deduction_paise if is_salaried else 0
    new_res = _compute_single_regime(normal_gross_paise, new_std, 0, 0, fy_rules.new_regime)

    lo, hi = 0, max(0, normal_gross_paise - old_std)
    if _compute_single_regime(normal_gross_paise, old_std + hi, 0, 0, fy_rules.old_regime).total_tax_paise > new_res.total_tax_paise:
        return hi
    while lo < hi:
        mid = (lo + hi) // 2
        old_tax = _compute_single_regime(normal_gross_paise, old_std + mid, 0, 0, fy_rules.old_regime).total_tax_paise
        if old_tax <= new_res.total_tax_paise:
            hi = mid
        else:
            lo = mid + 1
    return lo


def _floor_to_100_rupees(paise: int) -> int:
    """Rule 119A: round the interest base DOWN to the nearest multiple of ₹100 (10,000 paise)."""
    return (max(0, paise) // rupees(100)) * rupees(100)


def compute_advance_tax_schedule(
    net_liability_after_tds_paise: int,
    advance_tax_paid_paise: int,
    financial_year: str,
    *,
    is_senior_citizen: bool = False,
    has_business_income: bool = False,
    assessment_months: int = 4,
) -> tuple[bool, tuple[AdvanceTaxInstallment, ...], int, int, str]:
    """Quarterly advance tax schedule: Jun 15 (15%), Sep 15 (45%), Dec 15 (75%), Mar 15 (100%).

    Returns (applicable, schedule, interest_234b_paise, interest_234c_paise, exemption_note).

    `net_liability_after_tds_paise` MUST be the *assessed tax* — total tax liability MINUS TDS/TCS credit
    (never the gross tax before TDS). Advance tax already paid is passed separately.
    - Section 208: Advance tax applies only when assessed tax after TDS/TCS exceeds ₹10,000 (shortfall <= ₹10,000 -> ₹0).
    - Section 207: Resident senior citizens (60+) with NO business/profession income are exempt.
    - Section 234B: 1%/month simple interest from April 1 to filing month (default 4 months = Jul 31)
      on (assessed tax − advance tax paid) when advance tax paid < 90% of assessed tax.
    - Section 234C: 1%/month deferment interest on quarterly shortfalls (3 mo for Q1–Q3, 1 mo for Q4),
      respecting 12% (Q1) and 36% (Q2) statutory safe harbours.
    - Rule 119A: the amount on which interest is charged is rounded DOWN to the nearest multiple of ₹100.
    """
    if is_senior_citizen and not has_business_income:
        return (
            False,
            (),
            0,
            0,
            "Exempt under Section 207 (resident senior citizen aged 60+ with no business/profession income).",
        )

    fy_start = int(financial_year.split()[1].split("-")[0])
    applicable = net_liability_after_tds_paise > rupees(10_000)
    if not applicable:
        return False, (), 0, 0, ""

    quarters = [
        ("Q1", f"{fy_start}-06-15", 15, 12, 3),
        ("Q2", f"{fy_start}-09-15", 45, 36, 3),
        ("Q3", f"{fy_start}-12-15", 75, 75, 3),
        ("Q4", f"{fy_start + 1}-03-15", 100, 100, 1),
    ]
    schedule_list: list[AdvanceTaxInstallment] = []
    interest_234c = 0
    for q, dt, pct, safe_pct, months in quarters:
        req = round(net_liability_after_tds_paise * pct / 100.0)
        shortfall = max(0, req - advance_tax_paid_paise)
        schedule_list.append(
            AdvanceTaxInstallment(
                installment=q,
                due_date=dt,
                cumulative_pct=pct,
                cumulative_required_paise=req,
                paid_so_far_paise=advance_tax_paid_paise,
                shortfall_paise=shortfall,
            )
        )
        safe_req = round(net_liability_after_tds_paise * safe_pct / 100.0)
        if advance_tax_paid_paise < safe_req and shortfall > 0:
            interest_234c += round(_floor_to_100_rupees(shortfall) * months / 100)

    # Sec 234B triggers if < 90% of assessed tax paid by March 31 (1%/month from Apr 1 to filing)
    threshold_90 = round(net_liability_after_tds_paise * 90 / 100.0)
    interest_234b = 0
    if advance_tax_paid_paise < threshold_90:
        shortfall_b = _floor_to_100_rupees(max(0, net_liability_after_tds_paise - advance_tax_paid_paise))
        months_b = max(1, int(assessment_months))
        interest_234b = round(shortfall_b * months_b / 100)
    return True, tuple(schedule_list), interest_234b, interest_234c, ""


def extract_portfolio_prices(portfolio_overview: Optional[dict[str, Any]]) -> dict[str, int]:
    """Extract {symbol: lastMarketPricePaise} from Vignesh's /api/investments/portfolio payload."""
    prices: dict[str, int] = {}
    if not portfolio_overview:
        return prices
    for holding in portfolio_overview.get("holdings", []) or []:
        inst = holding.get("instrument") or {}
        symbol = inst.get("symbol")
        price = inst.get("lastMarketPricePaise")
        if symbol and isinstance(price, int) and price > 0:
            prices[str(symbol)] = price
    return prices


def compute_full_statutory_tax(
    inp: FiveHeadIncomeInput,
    deposits_telemetry: Optional[dict[str, Any]] = None,
    investments_telemetry: Optional[dict[str, Any]] = None,
    real_estate_telemetry: Optional[dict[str, Any]] = None,
    loans_telemetry: Optional[dict[str, Any]] = None,
    financial_year: str = "FY 2026-27",
    sec_54_by_property_paise: Optional[dict[str, int]] = None,
    sec_54ec_by_property_paise: Optional[dict[str, int]] = None,
    portfolio_overview: Optional[dict[str, Any]] = None,
) -> StatutoryTaxReport:
    fy_rules = get_rules(financial_year)
    limits = fy_rules.deduction_limits or DEFAULT_DEDUCTION_LIMITS

    is_any_senior = inp.is_senior_citizen or inp.is_super_senior_citizen
    deposits = compute_deposit_tax_from_telemetry(
        deposits_telemetry or {},
        savings_interest_paise=inp.savings_interest_paise,
        is_senior_citizen=is_any_senior,
        financial_year=financial_year,
    )
    loans = compute_loan_relief_from_telemetry(
        loans_telemetry or {},
        financial_year=financial_year,
    )
    cg = compute_capital_gains_from_telemetry(
        investments_telemetry or {},
        financial_year=financial_year,
        current_prices_by_symbol=extract_portfolio_prices(portfolio_overview),
    )
    # Map linked home-loan interest to let-out properties so it is NEVER double-deducted
    rental_prop_ids = {
        str(p.get("propertyId", ""))
        for p in (real_estate_telemetry or {}).get("rentalProperties", [])
        if p.get("propertyId")
    }
    mortgage_interest_by_prop: dict[str, int] = {}
    let_out_home_loan_interest = 0
    for loan_item in (loans_telemetry or {}).get("loans", []):
        linked_pid = loan_item.get("linkedPropertyId")
        if linked_pid and str(linked_pid) in rental_prop_ids:
            amt = int(loan_item.get("interestPaidFyPaise", 0))
            if amt > 0:
                key = str(linked_pid)
                mortgage_interest_by_prop[key] = mortgage_interest_by_prop.get(key, 0) + amt
                if str(loan_item.get("loanType", "")).upper() == "HOME_LOAN":
                    let_out_home_loan_interest += amt

    re_tax = compute_real_estate_tax_from_telemetry(
        real_estate_telemetry or {},
        mortgage_interest_by_property_paise=mortgage_interest_by_prop,
        sec_54_by_property_paise=sec_54_by_property_paise,
        sec_54ec_by_property_paise=sec_54ec_by_property_paise,
        financial_year=financial_year,
    )

    # 5 Income Heads
    business_taxable = (
        round(inp.business_professional_gross_paise * 50 / 100)
        if inp.use_presumptive_44ada
        else inp.business_professional_gross_paise
    )
    if re_tax.rentals:
        raw_hp_income = re_tax.total_net_house_property_income_paise
    else:
        nav = max(0, inp.house_property_rental_income_paise - inp.house_property_municipal_tax_paise)
        raw_hp_income = max(0, nav - round(nav * 30 / 100))

    # House property loss set-off: up to ₹2L in Old Regime, disallowed (₹0) in New Regime (Sec 115BAC)
    hp_new_income = max(0, raw_hp_income)
    hp_old_income = max(-rupees(2_00_000), raw_hp_income)

    # Short-term real estate gains are taxed at normal slab rates
    stcg_property_slab = sum(
        s.raw_gain_paise for s in re_tax.sales if s.recommended_method == "SLAB_STCG"
    )

    other_sources = (
        deposits.total_fy_deposit_interest_paise
        + inp.savings_interest_paise
        + inp.dividend_income_paise
        + inp.other_income_paise
        + max(0, cg.stcg_slab_paise)
    )
    normal_gross_new = inp.salary_gross_paise + business_taxable + hp_new_income + stcg_property_slab + other_sources
    normal_gross_old = inp.salary_gross_paise + business_taxable + hp_old_income + stcg_property_slab + other_sources
    normal_gross = normal_gross_new

    # Deductions (Old Regime) — exclude let-out linked mortgage interest from self-occupied 24(b)
    old_std = fy_rules.old_regime.standard_deduction_paise if inp.is_salaried else 0
    new_std = fy_rules.new_regime.standard_deduction_paise if inp.is_salaried else 0
    sec_80c = min(loans.home_loan_principal_repaid_paise + inp.deduction_80c_other_paise, limits.sec_80c_max_paise)
    self_80d_cap = limits.sec_80d_self_senior_max_paise if is_any_senior else limits.sec_80d_self_max_paise
    parents_80d_cap = (
        limits.sec_80d_parents_senior_max_paise if inp.parents_senior_citizen else limits.sec_80d_parents_max_paise
    )
    sec_80d = min(inp.deduction_80d_self_paise, self_80d_cap) + min(inp.deduction_80d_parents_paise, parents_80d_cap)
    sec_80ccd1b = min(inp.deduction_80ccd1b_nps_paise, limits.sec_80ccd1b_max_paise)
    remaining_self_occ_interest = max(0, loans.home_loan_interest_paid_paise - let_out_home_loan_interest)
    sec_24b = min(remaining_self_occ_interest, limits.sec_24b_self_occupied_max_paise)
    sec_80e = loans.sec_80e_deduction_old_paise
    sec_80tta_ttb = deposits.sec_80tta_deduction_old_paise + deposits.sec_80ttb_deduction_old_paise

    ded_map = {
        "standard_deduction": old_std,
        "hra": inp.hra_exemption_paise,
        "sec_80c": sec_80c,
        "sec_80d": sec_80d,
        "sec_80ccd1b": sec_80ccd1b,
        "sec_24b": sec_24b,
        "sec_80e": sec_80e,
        "sec_80g": inp.deduction_80g_paise,
        "sec_80tta_ttb": sec_80tta_ttb,
    }
    total_old_ded = sum(ded_map.values())

    special_rate_tax = cg.total_special_rate_tax_paise + re_tax.total_property_capital_gains_tax_paise
    ltcg_property_special = sum(
        max(0, (s.indexed_gain_paise or 0) - s.sec_54_exemption_paise - s.sec_54ec_exemption_paise)
        if s.recommended_method == "20%_WITH_INDEXATION"
        else s.net_taxable_gain_no_index_paise
        for s in re_tax.sales
        if s.is_long_term
    )
    special_income = (
        cg.net_stcg_111a_paise
        + cg.taxable_ltcg_112a_paise
        + max(0, cg.ltcg_other_paise)
        + ltcg_property_special
    )

    equity_cg_tax = cg.stcg_111a_tax_paise + cg.ltcg_112a_tax_paise
    old_age_rule = get_old_regime_rule_for_age(
        fy_rules,
        is_senior_citizen=inp.is_senior_citizen,
        is_super_senior_citizen=inp.is_super_senior_citizen,
    )
    new_res = _compute_single_regime(
        normal_gross_new, new_std, special_rate_tax, special_income, fy_rules.new_regime, equity_cg_tax_paise=equity_cg_tax
    )
    old_res = _compute_single_regime(
        normal_gross_old, total_old_ded, special_rate_tax, special_income, old_age_rule, equity_cg_tax_paise=equity_cg_tax
    )

    recommended = "NEW" if new_res.total_tax_paise <= old_res.total_tax_paise else "OLD"
    chosen_tax = new_res.total_tax_paise if recommended == "NEW" else old_res.total_tax_paise
    savings = abs(new_res.total_tax_paise - old_res.total_tax_paise)
    breakeven = find_breakeven_deductions(normal_gross, financial_year=financial_year, is_salaried=inp.is_salaried)

    tds_report = TdsReconciler().reconcile(
        form_16_tds_paise=inp.form_16_tds_paise,
        form_16a_tds_paise=deposits.total_tds_deducted_by_banks_paise,
        form_26as_tds_paise=inp.form_26as_tds_paise,
        ais_reported_tds_paise=inp.ais_reported_tds_paise,
        sec_194ia_tds_paise=re_tax.total_tds_194ia_paise,
        advance_tax_paid_paise=inp.advance_tax_paid_paise,
        self_assessment_tax_paid_paise=inp.self_assessment_tax_paid_paise,
    )

    net_after_tds = max(0, chosen_tax - tds_report.verified_tds_credit_paise)
    net_payable = max(0, chosen_tax - tds_report.total_taxes_already_paid_paise)
    refund = max(0, tds_report.total_taxes_already_paid_paise - chosen_tax)

    adv_applicable, adv_schedule, int_234b, int_234c, adv_exempt_note = compute_advance_tax_schedule(
        net_after_tds,
        inp.advance_tax_paid_paise,
        financial_year,
        is_senior_citizen=is_any_senior,
        has_business_income=inp.business_professional_gross_paise > 0,
    )

    income_heads = {
        "salary": inp.salary_gross_paise,
        "house_property": hp_new_income if recommended == "NEW" else hp_old_income,
        "business_profession": business_taxable,
        "capital_gains": special_income + stcg_property_slab,
        "other_sources": other_sources,
    }

    return StatutoryTaxReport(
        financial_year=fy_rules.financial_year,
        assessment_year=fy_rules.assessment_year,
        tax_year_label=fy_rules.tax_year_label,
        act_reference=fy_rules.act_reference,
        source_citation=fy_rules.source_citation,
        rule_version=fy_rules.rule_version,
        income_heads_paise=income_heads,
        deductions_breakdown_old_paise=ded_map,
        new_regime=new_res,
        old_regime=old_res,
        recommended_regime=recommended,
        tax_savings_paise=savings,
        breakeven_deductions_paise=breakeven,
        capital_gains=cg,
        real_estate=re_tax,
        deposits=deposits,
        loans=loans,
        tds_reconciliation=tds_report,
        net_tax_payable_paise=net_payable,
        estimated_refund_paise=refund,
        accrued_tax_provision_paise=net_payable,
        advance_tax_applicable=adv_applicable,
        advance_tax_schedule=adv_schedule,
        interest_234b_estimate_paise=int_234b,
        interest_234c_estimate_paise=int_234c,
        advance_tax_exemption_note=adv_exempt_note,
    )
