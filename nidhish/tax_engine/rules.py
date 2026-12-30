from dataclasses import dataclass, field
from typing import Optional


def rupees(amount: int) -> int:
    """Convert whole rupees to integer paise (FinPilot shared contract)."""
    return amount * 100


def format_inr(paise: int) -> str:
    """Format integer paise into Indian-grouped whole rupees (e.g., ₹1,25,000) using half-to-even rounding."""
    sign = "-" if paise < 0 else ""
    whole = round(abs(paise) / 100)
    s = str(whole)
    if len(s) > 3:
        last3 = s[-3:]
        rest = s[:-3]
        groups: list[str] = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        s = ",".join(groups) + "," + last3
    return f"{sign}₹{s}"


@dataclass(frozen=True)
class TaxSlab:
    lower_limit_paise: int
    upper_limit_paise: Optional[int]  # None means no upper limit
    rate_percent: float


@dataclass(frozen=True)
class SurchargeSlab:
    lower_limit_paise: int
    upper_limit_paise: Optional[int]
    rate_percent: float


@dataclass(frozen=True)
class CapitalGainsRules:
    stcg_111a_rate_percent: float
    ltcg_112a_rate_percent: float
    ltcg_112a_exemption_paise: int
    property_ltcg_without_indexation_rate_percent: float
    property_ltcg_with_indexation_rate_percent: float
    sec_54_max_exemption_paise: int
    sec_54ec_max_exemption_paise: int
    equity_holding_threshold_days: int = 365
    debt_gold_holding_threshold_days: int = 730
    property_holding_threshold_days: int = 730


@dataclass(frozen=True)
class DeductionLimits:
    sec_80c_max_paise: int
    sec_80d_self_max_paise: int
    sec_80d_self_senior_max_paise: int
    sec_80d_parents_max_paise: int
    sec_80d_parents_senior_max_paise: int
    sec_80ccd1b_max_paise: int
    sec_24b_self_occupied_max_paise: int
    sec_80tta_max_paise: int
    sec_80ttb_max_paise: int


@dataclass(frozen=True)
class TdsThresholds:
    sec_194a_regular_paise: int
    sec_194a_senior_paise: int
    sec_194a_rate_percent: float
    sec_194ia_property_threshold_paise: int
    sec_194ia_rate_percent: float


@dataclass(frozen=True)
class RegimeRule:
    regime_name: str  # "NEW" or "OLD"
    standard_deduction_paise: int
    rebate_87a_income_limit_paise: int
    rebate_87a_max_paise: int
    cess_percent: float
    slabs: tuple[TaxSlab, ...]
    surcharge_slabs: tuple[SurchargeSlab, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class FinancialYearRules:
    financial_year: str
    assessment_year: str
    source_citation: str
    new_regime: RegimeRule
    old_regime: RegimeRule
    tax_year_label: str = ""
    act_reference: str = "Income-Tax Act, 1961"
    rule_version: str = "v1.0"
    effective_from: str = ""
    effective_to: str = ""
    capital_gains: Optional[CapitalGainsRules] = None
    deduction_limits: Optional[DeductionLimits] = None
    tds_thresholds: Optional[TdsThresholds] = None


# Income-Tax Act 1961 -> Income-Tax Act, 2025 (Tax Year 2026-27 transition) reference crosswalk.
# Note: Mapping preserves legacy citations for historical reproducibility alongside Tax Year references.
SECTION_CROSSWALK: dict[str, dict[str, str]] = {
    "80C": {
        "act_1961": "Section 80C",
        "act_2025_ref": "Section 123 (Schedule XV — Eligible Savings & Home Loan Principal)",
        "category": "DEDUCTION",
        "summary": "Deduction up to ₹1.5L (Old Regime) for PPF, ELSS, EPF, LIC, and home loan principal.",
    },
    "80D": {
        "act_1961": "Section 80D",
        "act_2025_ref": "Section 126 (Health Insurance Premium Deduction)",
        "category": "DEDUCTION",
        "summary": "Deduction for medical insurance premiums for self, family, and parents (Old Regime).",
    },
    "80CCD(1B)": {
        "act_1961": "Section 80CCD(1B)",
        "act_2025_ref": "Section 124 (Additional NPS Tier-I Contribution)",
        "category": "DEDUCTION",
        "summary": "Additional deduction up to ₹50,000 for NPS Tier-I contribution (Old Regime).",
    },
    "80E": {
        "act_1961": "Section 80E",
        "act_2025_ref": "Section 129 (Education Loan Interest Deduction)",
        "category": "DEDUCTION",
        "summary": "Interest paid on higher-education loan for up to 8 consecutive tax years (Old Regime).",
    },
    "80G": {
        "act_1961": "Section 80G",
        "act_2025_ref": "Section 133 (Charitable Donations Deduction)",
        "category": "DEDUCTION",
        "summary": "Qualifying donations to notified charitable funds/institutions (Old Regime).",
    },
    "80TTA": {
        "act_1961": "Section 80TTA",
        "act_2025_ref": "Section 153 (Savings Account Interest Deduction — Non-Senior)",
        "category": "DEDUCTION",
        "summary": "Up to ₹10,000 on savings bank interest for non-senior citizens (Old Regime).",
    },
    "80TTB": {
        "act_1961": "Section 80TTB",
        "act_2025_ref": "Section 154 (Deposit Interest Deduction — Senior Citizens)",
        "category": "DEDUCTION",
        "summary": "Up to ₹50,000 on bank/post-office deposit interest for senior citizens (Old Regime).",
    },
    "24(a)": {
        "act_1961": "Section 24(a)",
        "act_2025_ref": "Section 22(1)(a) (Standard 30% House Property Deduction)",
        "category": "HOUSE_PROPERTY",
        "summary": "Flat 30% statutory deduction on Net Annual Value of let-out property.",
    },
    "24(b)": {
        "act_1961": "Section 24(b)",
        "act_2025_ref": "Section 22(1)(b) (Housing Loan Interest Deduction)",
        "category": "HOUSE_PROPERTY",
        "summary": "Interest on borrowed capital up to ₹2L for self-occupied property (Old Regime).",
    },
    "54": {
        "act_1961": "Section 54",
        "act_2025_ref": "Section 82 (Residential Property Capital Gain Rollover)",
        "category": "CAPITAL_GAINS",
        "summary": "Exemption on LTCG from residential house sale reinvested in a house (capped at ₹10 Cr).",
    },
    "54EC": {
        "act_1961": "Section 54EC",
        "act_2025_ref": "Section 85 (Capital Gain Bonds Exemption — NHAI/REC/PFC)",
        "category": "CAPITAL_GAINS",
        "summary": "Exemption up to ₹50L when LTCG from land/building is invested in 54EC bonds within 6 months.",
    },
    "87A": {
        "act_1961": "Section 87A",
        "act_2025_ref": "Section 156 (Tax Rebate for Resident Individuals)",
        "category": "REBATE",
        "summary": "Rebate on normal slab tax (excludes special-rate capital gains u/s 111A/112A).",
    },
    "111A": {
        "act_1961": "Section 111A",
        "act_2025_ref": "Section 196 (Short-Term Capital Gains on Listed Equity)",
        "category": "CAPITAL_GAINS",
        "summary": "STCG on STT-paid listed equity/equity MF taxed at 20%.",
    },
    "112A": {
        "act_1961": "Section 112A",
        "act_2025_ref": "Section 198 (Long-Term Capital Gains on Listed Equity)",
        "category": "CAPITAL_GAINS",
        "summary": "LTCG on STT-paid listed equity/equity MF taxed at 12.5% above ₹1.25L per year.",
    },
    "194A": {
        "act_1961": "Section 194A",
        "act_2025_ref": "Section 393(1) table entry (TDS on interest)",
        "category": "TDS",
        "summary": "10% TDS by banks when annual FD/RD interest crosses the statutory threshold. Maps to a specific interest sub-clause/table entry under consolidated Section 393 (not identical to property TDS).",
    },
    "194-IA": {
        "act_1961": "Section 194-IA",
        "act_2025_ref": "Section 393(1) table entry (TDS on immovable property)",
        "category": "TDS",
        "summary": "1% TDS deducted by buyer when property consideration is ₹50L or more. Maps to a distinct property-transfer table entry under consolidated Section 393.",
    },
    "44ADA": {
        "act_1961": "Section 44ADA",
        "act_2025_ref": "Section 58 (Presumptive Taxation for Professionals)",
        "category": "BUSINESS_PROFESSION",
        "summary": "50% of gross professional receipts deemed as taxable profit.",
    },
    "115BAC": {
        "act_1961": "Section 115BAC",
        "act_2025_ref": "Section 202 (Default Simplified New Tax Regime)",
        "category": "REGIME",
        "summary": "Default lower-rate tax regime with ₹75,000 standard deduction and fewer exemptions.",
    },
}


# Official CBDT Cost Inflation Index (CII) table (base 2001-02 = 100)
CII_TABLE: dict[str, int] = {
    "2001-02": 100,
    "2002-03": 105,
    "2003-04": 109,
    "2004-05": 113,
    "2005-06": 117,
    "2006-07": 122,
    "2007-08": 129,
    "2008-09": 137,
    "2009-10": 148,
    "2010-11": 167,
    "2011-12": 184,
    "2012-13": 200,
    "2013-14": 220,
    "2014-15": 240,
    "2015-16": 254,
    "2016-17": 264,
    "2017-18": 272,
    "2018-19": 280,
    "2019-20": 289,
    "2020-21": 301,
    "2021-22": 317,
    "2022-23": 331,
    "2023-24": 348,
    "2024-25": 363,
    "2025-26": 376,
    "2026-27": 384,  # Officially notified — CBDT Notification No. 85/2026, S.O. 3889(E), dated 15 July 2026, u/s 72(8)(a) of the Income-tax Act, 2025
}

# Financial years whose CII values are provisional projections (currently none — FY 2026-27 notified at 384)
PROVISIONAL_CII_YEARS: frozenset[str] = frozenset()


NEW_REGIME_SURCHARGE_SLABS: tuple[SurchargeSlab, ...] = (
    SurchargeSlab(rupees(0), rupees(50_00_000), 0.0),
    SurchargeSlab(rupees(50_00_000), rupees(1_00_00_000), 10.0),
    SurchargeSlab(rupees(1_00_00_000), rupees(2_00_00_000), 15.0),
    SurchargeSlab(rupees(2_00_00_000), None, 25.0),  # Capped at 25% under New Regime
)

OLD_REGIME_SURCHARGE_SLABS: tuple[SurchargeSlab, ...] = (
    SurchargeSlab(rupees(0), rupees(50_00_000), 0.0),
    SurchargeSlab(rupees(50_00_000), rupees(1_00_00_000), 10.0),
    SurchargeSlab(rupees(1_00_00_000), rupees(2_00_00_000), 15.0),
    SurchargeSlab(rupees(2_00_00_000), rupees(5_00_00_000), 25.0),
    SurchargeSlab(rupees(5_00_00_000), None, 37.0),
)

DEFAULT_DEDUCTION_LIMITS = DeductionLimits(
    sec_80c_max_paise=rupees(1_50_000),
    sec_80d_self_max_paise=rupees(25_000),
    sec_80d_self_senior_max_paise=rupees(50_000),
    sec_80d_parents_max_paise=rupees(25_000),
    sec_80d_parents_senior_max_paise=rupees(50_000),
    sec_80ccd1b_max_paise=rupees(50_000),
    sec_24b_self_occupied_max_paise=rupees(2_00_000),
    sec_80tta_max_paise=rupees(10_000),
    sec_80ttb_max_paise=rupees(50_000),
)

DEFAULT_CAPITAL_GAINS_RULES = CapitalGainsRules(
    stcg_111a_rate_percent=20.0,
    ltcg_112a_rate_percent=12.5,
    ltcg_112a_exemption_paise=rupees(1_25_000),
    property_ltcg_without_indexation_rate_percent=12.5,
    property_ltcg_with_indexation_rate_percent=20.0,
    sec_54_max_exemption_paise=rupees(10_00_00_000),  # ₹10 Crore
    sec_54ec_max_exemption_paise=rupees(50_00_000),   # ₹50 Lakh
)

# Versioned rules registry — never overwrite historical financial years in-place
TAX_RULES_BY_FY: dict[str, FinancialYearRules] = {
    "FY 2024-25": FinancialYearRules(
        financial_year="FY 2024-25",
        assessment_year="AY 2025-26",
        tax_year_label="PY 2024-25 / AY 2025-26",
        act_reference="Income-Tax Act, 1961",
        rule_version="v1.0",
        effective_from="2024-04-01",
        effective_to="2025-03-31",
        source_citation="Finance (No. 2) Act, 2024 — Income Tax Department of India",
        new_regime=RegimeRule(
            regime_name="NEW",
            standard_deduction_paise=rupees(75_000),
            rebate_87a_income_limit_paise=rupees(7_00_000),
            rebate_87a_max_paise=rupees(25_000),
            cess_percent=4.0,
            slabs=(
                TaxSlab(rupees(0), rupees(3_00_000), 0.0),
                TaxSlab(rupees(3_00_000), rupees(7_00_000), 5.0),
                TaxSlab(rupees(7_00_000), rupees(10_00_000), 10.0),
                TaxSlab(rupees(10_00_000), rupees(12_00_000), 15.0),
                TaxSlab(rupees(12_00_000), rupees(15_00_000), 20.0),
                TaxSlab(rupees(15_00_000), None, 30.0),
            ),
            surcharge_slabs=NEW_REGIME_SURCHARGE_SLABS,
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
            surcharge_slabs=OLD_REGIME_SURCHARGE_SLABS,
        ),
        capital_gains=DEFAULT_CAPITAL_GAINS_RULES,
        deduction_limits=DEFAULT_DEDUCTION_LIMITS,
        tds_thresholds=TdsThresholds(
            sec_194a_regular_paise=rupees(40_000),
            sec_194a_senior_paise=rupees(50_000),
            sec_194a_rate_percent=10.0,
            sec_194ia_property_threshold_paise=rupees(50_00_000),
            sec_194ia_rate_percent=1.0,
        ),
    ),
    "FY 2025-26": FinancialYearRules(
        financial_year="FY 2025-26",
        assessment_year="AY 2026-27",
        tax_year_label="PY 2025-26 / AY 2026-27",
        act_reference="Income-Tax Act, 1961",
        rule_version="v1.0",
        effective_from="2025-04-01",
        effective_to="2026-03-31",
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
            surcharge_slabs=NEW_REGIME_SURCHARGE_SLABS,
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
            surcharge_slabs=OLD_REGIME_SURCHARGE_SLABS,
        ),
        capital_gains=DEFAULT_CAPITAL_GAINS_RULES,
        deduction_limits=DEFAULT_DEDUCTION_LIMITS,
        tds_thresholds=TdsThresholds(
            sec_194a_regular_paise=rupees(50_000),
            sec_194a_senior_paise=rupees(1_00_000),
            sec_194a_rate_percent=10.0,
            sec_194ia_property_threshold_paise=rupees(50_00_000),
            sec_194ia_rate_percent=1.0,
        ),
    ),
    "FY 2026-27": FinancialYearRules(
        financial_year="FY 2026-27",
        assessment_year="AY 2027-28",
        tax_year_label="Tax Year 2026-27",
        act_reference="Income-Tax Act, 2025 (with 1961 Act crosswalk)",
        rule_version="v1.0",
        effective_from="2026-04-01",
        effective_to="2027-03-31",
        source_citation="Income-Tax Act, 2025 & Finance Act, 2026 — Official Gazette of India",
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
            surcharge_slabs=NEW_REGIME_SURCHARGE_SLABS,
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
            surcharge_slabs=OLD_REGIME_SURCHARGE_SLABS,
        ),
        capital_gains=DEFAULT_CAPITAL_GAINS_RULES,
        deduction_limits=DEFAULT_DEDUCTION_LIMITS,
        tds_thresholds=TdsThresholds(
            sec_194a_regular_paise=rupees(50_000),
            sec_194a_senior_paise=rupees(1_00_000),
            sec_194a_rate_percent=10.0,
            sec_194ia_property_threshold_paise=rupees(50_00_000),
            sec_194ia_rate_percent=1.0,
        ),
    ),
}


def get_rules(financial_year: str = "FY 2025-26") -> FinancialYearRules:
    if financial_year not in TAX_RULES_BY_FY:
        raise ValueError(f"Unsupported financial year: {financial_year}")
    return TAX_RULES_BY_FY[financial_year]


def list_supported_financial_years() -> list[str]:
    return list(TAX_RULES_BY_FY.keys())


def get_section_crosswalk(section_1961: str) -> dict[str, str]:
    key = section_1961.strip()
    if key not in SECTION_CROSSWALK:
        raise KeyError(f"No crosswalk mapping found for section: {section_1961}")
    return SECTION_CROSSWALK[key]


def get_cii(fy_short: str) -> int:
    """Return CBDT Cost Inflation Index for a short FY string like '2024-25'."""
    val, _ = get_cii_info(fy_short)
    return val


def get_cii_info(fy_short: str) -> tuple[int, bool]:
    """Return (cii_value, is_provisional) so callers can warn on unnotified CII years."""
    normalized = fy_short.strip().replace("FY ", "")
    if normalized not in CII_TABLE:
        raise ValueError(f"CII unavailable for financial year: {fy_short}")
    return CII_TABLE[normalized], (normalized in PROVISIONAL_CII_YEARS)


def get_old_regime_rule_for_age(
    fy_rules: FinancialYearRules,
    is_senior_citizen: bool = False,
    is_super_senior_citizen: bool = False,
) -> RegimeRule:
    """Return Old Regime slabs adjusted for resident age brackets (<60: ₹2.5L, 60–79: ₹3L, 80+: ₹5L)."""
    base = fy_rules.old_regime
    if is_super_senior_citizen:
        slabs = (
            TaxSlab(rupees(0), rupees(5_00_000), 0.0),
            TaxSlab(rupees(5_00_000), rupees(10_00_000), 20.0),
            TaxSlab(rupees(10_00_000), None, 30.0),
        )
    elif is_senior_citizen:
        slabs = (
            TaxSlab(rupees(0), rupees(3_00_000), 0.0),
            TaxSlab(rupees(3_00_000), rupees(5_00_000), 5.0),
            TaxSlab(rupees(5_00_000), rupees(10_00_000), 20.0),
            TaxSlab(rupees(10_00_000), None, 30.0),
        )
    else:
        return base
    return RegimeRule(
        regime_name=base.regime_name,
        standard_deduction_paise=base.standard_deduction_paise,
        rebate_87a_income_limit_paise=base.rebate_87a_income_limit_paise,
        rebate_87a_max_paise=base.rebate_87a_max_paise,
        cess_percent=base.cess_percent,
        slabs=slabs,
        surcharge_slabs=base.surcharge_slabs,
    )
