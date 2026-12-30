from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from nidhish.tax_engine.rules import DEFAULT_DEDUCTION_LIMITS, get_rules, rupees


@dataclass(frozen=True)
class DepositTaxSummary:
    financial_year: str
    is_senior_citizen: bool
    total_fy_deposit_interest_paise: int
    savings_interest_paise: int
    total_tds_deducted_by_banks_paise: int
    estimated_sec_194a_tds_paise: int
    sec_194a_threshold_paise: int
    sec_194a_applicable: bool
    tds_reconciliation_diff_paise: int  # bank reported - estimated
    sec_80tta_deduction_old_paise: int
    sec_80ttb_deduction_old_paise: int
    net_taxable_interest_old_paise: int
    net_taxable_interest_new_paise: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class LoanTaxReliefSummary:
    financial_year: str
    home_loan_interest_paid_paise: int
    home_loan_principal_repaid_paise: int
    education_loan_interest_paid_paise: int
    sec_24b_deduction_old_paise: int
    sec_80c_principal_eligible_old_paise: int
    sec_80e_deduction_old_paise: int
    total_loan_deductions_old_paise: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def compute_deposit_tax_from_telemetry(
    telemetry: dict[str, Any],
    savings_interest_paise: int = 0,
    is_senior_citizen: bool = False,
    financial_year: str = "FY 2025-26",
) -> DepositTaxSummary:
    """Consume Vignesh's GET /api/v1/internal/cfo/deposits-interest payload."""
    fy_rules = get_rules(financial_year)
    limits = fy_rules.deduction_limits or DEFAULT_DEDUCTION_LIMITS
    tds = fy_rules.tds_thresholds

    fy_interest = int(telemetry.get("totalFyAccruedInterestPaise", 0))
    tds_reported = int(telemetry.get("totalTdsDeductedPaise", 0))

    if tds:
        threshold = tds.sec_194a_senior_paise if is_senior_citizen else tds.sec_194a_regular_paise
        rate = tds.sec_194a_rate_percent
    else:
        threshold = rupees(100_000 if is_senior_citizen else 50_000)
        rate = 10.0

    # Section 194A TDS applies per bank (threshold checked independently per banking institution)
    deposits_list = telemetry.get("deposits") or []
    if deposits_list:
        by_bank: dict[str, int] = {}
        for dep in deposits_list:
            bank_key = str(dep.get("bankId") or dep.get("institutionName") or dep.get("depositId") or "default").strip().lower()
            by_bank[bank_key] = by_bank.get(bank_key, 0) + int(dep.get("fyAccruedInterestPaise", 0))
        estimated_tds = sum(
            round(bank_int * rate / 100.0) for bank_int in by_bank.values() if bank_int > threshold
        )
        applicable = any(bank_int > threshold for bank_int in by_bank.values())
    else:
        applicable = fy_interest > threshold
        estimated_tds = round(fy_interest * rate / 100.0) if applicable else 0

    if is_senior_citizen:
        ded_80tta = 0
        ded_80ttb = min(fy_interest + savings_interest_paise, limits.sec_80ttb_max_paise)
    else:
        ded_80tta = min(savings_interest_paise, limits.sec_80tta_max_paise)
        ded_80ttb = 0

    gross_interest = fy_interest + savings_interest_paise
    net_old = max(0, gross_interest - ded_80tta - ded_80ttb)

    return DepositTaxSummary(
        financial_year=financial_year,
        is_senior_citizen=is_senior_citizen,
        total_fy_deposit_interest_paise=fy_interest,
        savings_interest_paise=savings_interest_paise,
        total_tds_deducted_by_banks_paise=tds_reported,
        estimated_sec_194a_tds_paise=estimated_tds,
        sec_194a_threshold_paise=threshold,
        sec_194a_applicable=applicable,
        tds_reconciliation_diff_paise=tds_reported - estimated_tds,
        sec_80tta_deduction_old_paise=ded_80tta,
        sec_80ttb_deduction_old_paise=ded_80ttb,
        net_taxable_interest_old_paise=net_old,
        net_taxable_interest_new_paise=gross_interest,
    )


def compute_loan_relief_from_telemetry(
    telemetry: dict[str, Any],
    financial_year: str = "FY 2025-26",
    is_let_out_home_loan: bool = False,
) -> LoanTaxReliefSummary:
    """Consume Vignesh's GET /api/v1/internal/cfo/loans-tax-data payload."""
    fy_rules = get_rules(financial_year)
    limits = fy_rules.deduction_limits or DEFAULT_DEDUCTION_LIMITS

    home_interest = int(telemetry.get("homeLoanInterestPaidFyPaise", 0))
    home_principal = int(telemetry.get("homeLoanPrincipalRepaidFyPaise", 0))
    edu_interest = int(telemetry.get("educationLoanInterestPaidFyPaise", 0))

    sec_24b = home_interest if is_let_out_home_loan else min(home_interest, limits.sec_24b_self_occupied_max_paise)
    sec_80c_principal = min(home_principal, limits.sec_80c_max_paise)
    sec_80e = edu_interest  # Uncapped for up to 8 consecutive assessment years

    return LoanTaxReliefSummary(
        financial_year=financial_year,
        home_loan_interest_paid_paise=home_interest,
        home_loan_principal_repaid_paise=home_principal,
        education_loan_interest_paid_paise=edu_interest,
        sec_24b_deduction_old_paise=sec_24b,
        sec_80c_principal_eligible_old_paise=sec_80c_principal,
        sec_80e_deduction_old_paise=sec_80e,
        total_loan_deductions_old_paise=sec_24b + sec_80c_principal + sec_80e,
    )
