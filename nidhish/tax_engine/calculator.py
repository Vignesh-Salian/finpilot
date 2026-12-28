from dataclasses import dataclass
from nidhish.tax_engine.rules import RegimeRule, get_rules


@dataclass(frozen=True)
class TaxBreakdown:
    regime: str
    gross_income_paise: int
    total_deductions_paise: int
    taxable_income_paise: int
    slab_tax_paise: int
    rebate_87a_paise: int
    cess_paise: int
    total_tax_paise: int


@dataclass(frozen=True)
class RegimeComparison:
    financial_year: str
    source_citation: str
    new_regime: TaxBreakdown
    old_regime: TaxBreakdown
    recommended_regime: str
    tax_savings_paise: int


def calculate_slab_tax(taxable_income_paise: int, rule: RegimeRule) -> int:
    """Slice taxable income across slabs and sum the tax for each slice."""
    if taxable_income_paise <= 0:
        return 0

    total_tax = 0
    for slab in rule.slabs:
        if taxable_income_paise <= slab.lower_limit_paise:
            break

        if slab.upper_limit_paise is None:
            slab_top = taxable_income_paise
        else:
            slab_top = min(taxable_income_paise, slab.upper_limit_paise)

        taxable_in_slab = slab_top - slab.lower_limit_paise
        total_tax += round(taxable_in_slab * slab.rate_percent / 100)

    return total_tax


def compute_rebate_87a(taxable_income_paise: int, slab_tax_paise: int, rule: RegimeRule) -> int:
    """Compute Section 87A rebate including statutory marginal relief under the New Regime."""
    if taxable_income_paise <= rule.rebate_87a_income_limit_paise:
        return min(slab_tax_paise, rule.rebate_87a_max_paise)
    if rule.regime_name == "NEW":
        excess_income = taxable_income_paise - rule.rebate_87a_income_limit_paise
        if slab_tax_paise > excess_income:
            return slab_tax_paise - excess_income
    return 0


def calculate_regime_tax(
    gross_income_paise: int,
    rule: RegimeRule,
    extra_deductions_paise: int = 0,
    is_salaried: bool = True,
) -> TaxBreakdown:
    if gross_income_paise < 0 or extra_deductions_paise < 0:
        raise ValueError("Income and deductions must be non-negative integers (paise).")

    standard_deduction = rule.standard_deduction_paise if is_salaried else 0
    total_deductions = standard_deduction + extra_deductions_paise
    taxable_income = max(0, gross_income_paise - total_deductions)

    slab_tax = calculate_slab_tax(taxable_income, rule)
    rebate = compute_rebate_87a(taxable_income, slab_tax, rule)

    tax_after_rebate = slab_tax - rebate
    cess = round(tax_after_rebate * rule.cess_percent / 100)
    total_tax = tax_after_rebate + cess

    return TaxBreakdown(
        regime=rule.regime_name,
        gross_income_paise=gross_income_paise,
        total_deductions_paise=total_deductions,
        taxable_income_paise=taxable_income,
        slab_tax_paise=slab_tax,
        rebate_87a_paise=rebate,
        cess_paise=cess,
        total_tax_paise=total_tax,
    )


def compare_regimes(
    gross_income_paise: int,
    old_regime_deductions_paise: int = 0,
    is_salaried: bool = True,
    financial_year: str = "FY 2025-26",
) -> RegimeComparison:
    fy_rules = get_rules(financial_year)

    # Extra deductions (80C, 80D, HRA, etc.) apply only in the Old Regime
    new_result = calculate_regime_tax(
        gross_income_paise=gross_income_paise,
        rule=fy_rules.new_regime,
        extra_deductions_paise=0,
        is_salaried=is_salaried,
    )
    old_result = calculate_regime_tax(
        gross_income_paise=gross_income_paise,
        rule=fy_rules.old_regime,
        extra_deductions_paise=old_regime_deductions_paise,
        is_salaried=is_salaried,
    )

    if new_result.total_tax_paise <= old_result.total_tax_paise:
        recommended = "NEW"
    else:
        recommended = "OLD"

    savings = abs(new_result.total_tax_paise - old_result.total_tax_paise)

    return RegimeComparison(
        financial_year=fy_rules.financial_year,
        source_citation=fy_rules.source_citation,
        new_regime=new_result,
        old_regime=old_result,
        recommended_regime=recommended,
        tax_savings_paise=savings,
    )