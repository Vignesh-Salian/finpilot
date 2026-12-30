from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date
from typing import Any, Optional

from nidhish.tax_engine.rules import DEFAULT_CAPITAL_GAINS_RULES, format_inr, get_cii_info, get_rules, rupees

INDEXATION_CUTOFF_DATE = "2024-07-23"


def date_to_short_fy(iso_date: str) -> str:
    d = date.fromisoformat(iso_date[:10])
    start = d.year if d.month >= 4 else d.year - 1
    return f"{start}-{(start + 1) % 100:02d}"


@dataclass(frozen=True)
class PropertySaleTaxResult:
    property_id: str
    property_name: str
    property_type: str
    purchase_date: str
    sale_date: str
    holding_days: int
    is_long_term: bool
    gross_sale_proceeds_paise: int
    sale_expenses_paise: int
    cost_basis_paise: int
    indexed_cost_basis_paise: Optional[int]
    raw_gain_paise: int
    indexed_gain_paise: Optional[int]
    sec_54_exemption_paise: int
    sec_54ec_exemption_paise: int
    net_taxable_gain_no_index_paise: int
    tax_without_indexation_paise: int
    tax_with_indexation_paise: Optional[int]
    recommended_method: str  # "12.5%_NO_INDEXATION" | "20%_WITH_INDEXATION" | "SLAB_STCG"
    optimal_tax_paise: int
    tds_194ia_paise: int
    notes: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class RentalPropertyTaxResult:
    property_id: str
    property_name: str
    gross_annual_rent_paise: int
    municipal_tax_paise: int
    net_annual_value_paise: int
    standard_deduction_24a_paise: int
    interest_24b_paise: int
    taxable_house_property_income_paise: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class RealEstateTaxSummary:
    financial_year: str
    total_property_capital_gains_tax_paise: int
    total_tds_194ia_paise: int
    total_sec_54_exemption_paise: int
    total_sec_54ec_exemption_paise: int
    total_net_house_property_income_paise: int
    sales: tuple[PropertySaleTaxResult, ...]
    rentals: tuple[RentalPropertyTaxResult, ...]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["sales"] = [s.to_dict() for s in self.sales]
        d["rentals"] = [r.to_dict() for r in self.rentals]
        return d


def compute_property_sale_tax(
    sale: dict[str, Any],
    sec_54_reinvestment_paise: int = 0,
    sec_54ec_bond_paise: int = 0,
    financial_year: str = "FY 2026-27",
) -> PropertySaleTaxResult:
    fy_rules = get_rules(financial_year)
    cg = fy_rules.capital_gains or DEFAULT_CAPITAL_GAINS_RULES
    tds = fy_rules.tds_thresholds

    purchase_date = str(sale["purchaseDate"])
    sale_date = str(sale["saleDate"])
    holding_days = int(sale.get("holdingDays", 0))
    prop_type = str(sale.get("propertyType", "LAND_PLOT")).upper()
    is_ltcg = holding_days >= cg.property_holding_threshold_days

    gross_proceeds = int(sale.get("grossSaleProceedsPaise", 0))
    sale_expenses = int(sale.get("saleExpensesPaise", 0))
    net_proceeds = max(0, gross_proceeds - sale_expenses)
    cost_basis = int(sale.get("totalCostBasisPaise", 0))
    raw_gain = max(0, net_proceeds - cost_basis)

    # Section 194-IA TDS: 1% when consideration >= ₹50L (agricultural land excluded)
    tds_threshold = tds.sec_194ia_property_threshold_paise if tds else rupees(50_00_000)
    tds_rate = tds.sec_194ia_rate_percent if tds else 1.0
    if gross_proceeds >= tds_threshold and prop_type != "AGRICULTURAL_LAND":
        tds_194ia = round(gross_proceeds * tds_rate / 100.0)
    else:
        tds_194ia = 0

    if not is_ltcg:
        return PropertySaleTaxResult(
            property_id=str(sale.get("propertyId", "sim_prop")),
            property_name=str(sale.get("propertyName", "Simulated Property")),
            property_type=prop_type,
            purchase_date=purchase_date,
            sale_date=sale_date,
            holding_days=holding_days,
            is_long_term=False,
            gross_sale_proceeds_paise=gross_proceeds,
            sale_expenses_paise=sale_expenses,
            cost_basis_paise=cost_basis,
            indexed_cost_basis_paise=None,
            raw_gain_paise=raw_gain,
            indexed_gain_paise=None,
            sec_54_exemption_paise=0,
            sec_54ec_exemption_paise=0,
            net_taxable_gain_no_index_paise=raw_gain,
            tax_without_indexation_paise=0,
            tax_with_indexation_paise=None,
            recommended_method="SLAB_STCG",
            optimal_tax_paise=0,  # Added to normal slab income in aggregator
            tds_194ia_paise=tds_194ia,
            notes="Held < 24 months: taxed at normal slab rate. Sec 54/54EC exemptions apply only to LTCG.",
        )

    # Exemptions (Sec 54 applies to residential house; Sec 54EC to land or building)
    is_residential = prop_type in {"RESIDENTIAL_APARTMENT", "RESIDENTIAL_VILLA"}
    sec_54_applied = (
        min(max(0, sec_54_reinvestment_paise), cg.sec_54_max_exemption_paise, raw_gain)
        if is_residential
        else 0
    )
    remaining_after_54 = max(0, raw_gain - sec_54_applied)
    sec_54ec_applied = min(max(0, sec_54ec_bond_paise), cg.sec_54ec_max_exemption_paise, remaining_after_54)

    net_taxable_no_index = max(0, raw_gain - sec_54_applied - sec_54ec_applied)
    tax_no_index = round(net_taxable_no_index * cg.property_ltcg_without_indexation_rate_percent / 100.0)

    # Dual-method grandfathered option for properties acquired BEFORE July 23, 2024
    indexed_cost: Optional[int] = None
    indexed_gain: Optional[int] = None
    tax_with_index: Optional[int] = None
    recommended = "12.5%_NO_INDEXATION"
    optimal_tax = tax_no_index
    note = "Post-July 2024 rule: taxed at 12.5% without indexation."

    if purchase_date < INDEXATION_CUTOFF_DATE:
        buy_fy = date_to_short_fy(purchase_date)
        sale_fy = date_to_short_fy(sale_date)
        try:
            buy_cii, buy_prov = get_cii_info(buy_fy)
            sale_cii, sale_prov = get_cii_info(sale_fy)
            prov_note = (
                f" [Provisional/unnotified CII={sale_cii} used for {sale_fy}; verify once CBDT notifies.]"
                if (buy_prov or sale_prov)
                else ""
            )
            base_cost = int(sale.get("basePurchasePricePaise", 0)) + int(sale.get("stampDutyAndRegistrationPaise", 0))
            if base_cost <= 0:
                base_cost = cost_basis
            indexed_base = round(base_cost * sale_cii / buy_cii)
            indexed_imp = 0
            for imp in sale.get("improvements", []):
                imp_fy = date_to_short_fy(str(imp["expenseDate"]))
                imp_cii, _ = get_cii_info(imp_fy)
                indexed_imp += round(int(imp["amountPaise"]) * sale_cii / imp_cii)
            indexed_cost = indexed_base + indexed_imp
            indexed_gain = max(0, net_proceeds - indexed_cost)
            net_taxable_idx = max(0, indexed_gain - sec_54_applied - sec_54ec_applied)
            tax_with_index = round(net_taxable_idx * cg.property_ltcg_with_indexation_rate_percent / 100.0)
            if tax_with_index < tax_no_index:
                recommended = "20%_WITH_INDEXATION"
                optimal_tax = tax_with_index
                note = f"Pre-July 23, 2024 grandfathering: 20% with CII indexation ({buy_cii}->{sale_cii}) saves {format_inr(tax_no_index - tax_with_index)}.{prov_note}"
            else:
                note = f"Pre-July 23, 2024 grandfathering: 12.5% without indexation is lower (saves {format_inr(tax_with_index - tax_no_index)}).{prov_note}"
        except ValueError:
            pass

    return PropertySaleTaxResult(
        property_id=str(sale.get("propertyId", "sim_prop")),
        property_name=str(sale.get("propertyName", "Simulated Property")),
        property_type=prop_type,
        purchase_date=purchase_date,
        sale_date=sale_date,
        holding_days=holding_days,
        is_long_term=True,
        gross_sale_proceeds_paise=gross_proceeds,
        sale_expenses_paise=sale_expenses,
        cost_basis_paise=cost_basis,
        indexed_cost_basis_paise=indexed_cost,
        raw_gain_paise=raw_gain,
        indexed_gain_paise=indexed_gain,
        sec_54_exemption_paise=sec_54_applied,
        sec_54ec_exemption_paise=sec_54ec_applied,
        net_taxable_gain_no_index_paise=net_taxable_no_index,
        tax_without_indexation_paise=tax_no_index,
        tax_with_indexation_paise=tax_with_index,
        recommended_method=recommended,
        optimal_tax_paise=optimal_tax,
        tds_194ia_paise=tds_194ia,
        notes=note,
    )


def compute_real_estate_tax_from_telemetry(
    telemetry: dict[str, Any],
    mortgage_interest_by_property_paise: Optional[dict[str, int]] = None,
    sec_54_by_property_paise: Optional[dict[str, int]] = None,
    sec_54ec_by_property_paise: Optional[dict[str, int]] = None,
    financial_year: str = "FY 2026-27",
) -> RealEstateTaxSummary:
    """Consume Vignesh's GET /api/v1/internal/cfo/real-estate-trades payload."""
    mortgage_interest_by_property_paise = mortgage_interest_by_property_paise or {}
    sec_54_by_property_paise = sec_54_by_property_paise or {}
    sec_54ec_by_property_paise = sec_54ec_by_property_paise or {}

    sales_results: list[PropertySaleTaxResult] = []
    for sale in telemetry.get("realizedSales", []):
        pid = str(sale.get("propertyId", ""))
        sales_results.append(
            compute_property_sale_tax(
                sale=sale,
                sec_54_reinvestment_paise=sec_54_by_property_paise.get(pid, 0),
                sec_54ec_bond_paise=sec_54ec_by_property_paise.get(pid, 0),
                financial_year=financial_year,
            )
        )

    rental_results: list[RentalPropertyTaxResult] = []
    for prop in telemetry.get("rentalProperties", []):
        pid = str(prop.get("propertyId", ""))
        gross_rent = int(prop.get("annualGrossRentalIncomePaise", 0))
        municipal = int(prop.get("annualMunicipalTaxPaise", 0))
        nav = max(0, gross_rent - municipal)
        std_24a = round(nav * 30 / 100)  # Section 24(a) flat 30% deduction
        interest_24b = int(mortgage_interest_by_property_paise.get(pid, 0))
        taxable_hp = nav - std_24a - interest_24b
        rental_results.append(
            RentalPropertyTaxResult(
                property_id=pid,
                property_name=str(prop.get("propertyName", "")),
                gross_annual_rent_paise=gross_rent,
                municipal_tax_paise=municipal,
                net_annual_value_paise=nav,
                standard_deduction_24a_paise=std_24a,
                interest_24b_paise=interest_24b,
                taxable_house_property_income_paise=taxable_hp,
            )
        )

    return RealEstateTaxSummary(
        financial_year=financial_year,
        total_property_capital_gains_tax_paise=sum(s.optimal_tax_paise for s in sales_results),
        total_tds_194ia_paise=sum(s.tds_194ia_paise for s in sales_results),
        total_sec_54_exemption_paise=sum(s.sec_54_exemption_paise for s in sales_results),
        total_sec_54ec_exemption_paise=sum(s.sec_54ec_exemption_paise for s in sales_results),
        total_net_house_property_income_paise=sum(r.taxable_house_property_income_paise for r in rental_results),
        sales=tuple(sales_results),
        rentals=tuple(rental_results),
    )
