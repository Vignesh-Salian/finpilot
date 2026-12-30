from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from nidhish.tax_engine.rules import format_inr


@dataclass(frozen=True)
class TdsMismatch:
    source: str  # "FORM_16" | "FORM_16A" | "AIS"
    expected_paise: int
    form_26as_paise: int
    diff_paise: int
    severity: str  # "INFO" | "WARNING" | "HIGH"
    message: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class TdsReconciliationReport:
    form_16_tds_paise: int
    form_16a_tds_paise: int
    form_26as_tds_paise: int
    ais_reported_tds_paise: int
    sec_194ia_tds_paise: int
    advance_tax_paid_paise: int
    self_assessment_tax_paid_paise: int
    verified_tds_credit_paise: int
    total_taxes_already_paid_paise: int
    status: str  # "RECONCILED" | "MISMATCH_DETECTED"
    mismatches: tuple[TdsMismatch, ...]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["mismatches"] = [m.to_dict() for m in self.mismatches]
        return d


class TdsReconciler:
    """Reconciles Form 16, Form 16A, Form 26AS, AIS & Advance Tax credits."""

    TOLERANCE_PAISE = 100  # ₹1 rounding tolerance

    def reconcile(
        self,
        form_16_tds_paise: int = 0,
        form_16a_tds_paise: int = 0,
        form_26as_tds_paise: int = 0,
        ais_reported_tds_paise: int = 0,
        sec_194ia_tds_paise: int = 0,
        advance_tax_paid_paise: int = 0,
        self_assessment_tax_paid_paise: int = 0,
    ) -> TdsReconciliationReport:
        mismatches: list[TdsMismatch] = []
        claimed_forms = form_16_tds_paise + form_16a_tds_paise + sec_194ia_tds_paise

        if form_26as_tds_paise > 0 and abs(claimed_forms - form_26as_tds_paise) > self.TOLERANCE_PAISE:
            diff = claimed_forms - form_26as_tds_paise
            mismatches.append(
                TdsMismatch(
                    source="FORM_16/16A_VS_26AS",
                    expected_paise=claimed_forms,
                    form_26as_paise=form_26as_tds_paise,
                    diff_paise=diff,
                    severity="HIGH" if abs(diff) >= 500_000 else "WARNING",
                    message=(
                        f"Combined Form 16/16A/194-IA TDS ({format_inr(claimed_forms)}) differs from "
                        f"Form 26AS ({format_inr(form_26as_tds_paise)}) by {format_inr(abs(diff))}."
                    ),
                )
            )

        if ais_reported_tds_paise > 0 and form_26as_tds_paise > 0:
            diff_ais = ais_reported_tds_paise - form_26as_tds_paise
            if abs(diff_ais) > self.TOLERANCE_PAISE:
                mismatches.append(
                    TdsMismatch(
                        source="AIS_VS_26AS",
                        expected_paise=ais_reported_tds_paise,
                        form_26as_paise=form_26as_tds_paise,
                        diff_paise=diff_ais,
                        severity="WARNING",
                        message=(
                            f"AIS TDS ({format_inr(ais_reported_tds_paise)}) differs from "
                            f"Form 26AS ({format_inr(form_26as_tds_paise)}) by {format_inr(abs(diff_ais))}."
                        ),
                    )
                )

        # Conservative credit rule: use Form 26AS when present, else Form 16+16A+194-IA
        verified_tds = form_26as_tds_paise if form_26as_tds_paise > 0 else claimed_forms
        total_paid = verified_tds + advance_tax_paid_paise + self_assessment_tax_paid_paise

        return TdsReconciliationReport(
            form_16_tds_paise=form_16_tds_paise,
            form_16a_tds_paise=form_16a_tds_paise,
            form_26as_tds_paise=form_26as_tds_paise,
            ais_reported_tds_paise=ais_reported_tds_paise,
            sec_194ia_tds_paise=sec_194ia_tds_paise,
            advance_tax_paid_paise=advance_tax_paid_paise,
            self_assessment_tax_paid_paise=self_assessment_tax_paid_paise,
            verified_tds_credit_paise=verified_tds,
            total_taxes_already_paid_paise=total_paid,
            status="RECONCILED" if not mismatches else "MISMATCH_DETECTED",
            mismatches=tuple(mismatches),
        )
