from dataclasses import dataclass
from typing import Optional


def rupees(amount: int) -> int:
    """Convert whole rupees to integer paise (FinPilot shared contract)."""
    return amount * 100


@dataclass(frozen=True)
class TaxSlab:
    lower_limit_paise: int
    upper_limit_paise: Optional[int]  # None means no upper limit
    rate_percent: float


@dataclass(frozen=True)
class RegimeRule:
    regime_name: str  # "NEW" or "OLD"
    standard_deduction_paise: int
    rebate_87a_income_limit_paise: int
    rebate_87a_max_paise: int
    cess_percent: float
    slabs: tuple[TaxSlab, ...]


@dataclass(frozen=True)
class FinancialYearRules:
    financial_year: str
    assessment_year: str
    source_citation: str
    new_regime: RegimeRule
    old_regime: RegimeRule


# Versioned rules registry — add more FYs here later without touching old ones
TAX_RULES_BY_FY: dict[str, FinancialYearRules] = {
    "FY 2025-26": FinancialYearRules(
        financial_year="FY 2025-26",
        assessment_year="AY 2026-27",
        source_citation="Finance Act, 2025 — Income Tax Department of India",
        new_regime=RegimeRule(
            regime_name="NEW",
            standard_deduction_paise=rupees(75_000),
            rebate_87a_income_limit_paise=rupees(12_00_000),
            rebate_87a_max_paise=rupees(60_000),
            cess_percent=4.0,
            slabs=(
                TaxSlab(rupees(0), rupees(4_00_000), 0.0),
                TaxSlab(rupees(4_00_000), rupees(8_00_000), 5.0),
                TaxSlab(rupees(8_00_000), rupees(12_00_000), 10.0),
                TaxSlab(rupees(12_00_000), rupees(16_00_000), 15.0),
                TaxSlab(rupees(16_00_000), rupees(20_00_000), 20.0),
                TaxSlab(rupees(20_00_000), rupees(24_00_000), 25.0),
                TaxSlab(rupees(24_00_000), None, 30.0),
            ),
        ),
        old_regime=RegimeRule(
            regime_name="OLD",
            standard_deduction_paise=rupees(50_000),
            rebate_87a_income_limit_paise=rupees(5_00_000),
            rebate_87a_max_paise=rupees(12_500),
            cess_percent=4.0,
            slabs=(
                TaxSlab(rupees(0), rupees(2_50_000), 0.0),
                TaxSlab(rupees(2_50_000), rupees(5_00_000), 5.0),
                TaxSlab(rupees(5_00_000), rupees(10_00_000), 20.0),
                TaxSlab(rupees(10_00_000), None, 30.0),
            ),
        ),
    ),
}


def get_rules(financial_year: str = "FY 2025-26") -> FinancialYearRules:
    if financial_year not in TAX_RULES_BY_FY:
        raise ValueError(f"Unsupported financial year: {financial_year}")
    return TAX_RULES_BY_FY[financial_year]