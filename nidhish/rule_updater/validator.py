from __future__ import annotations

from datetime import date
import json
import re
from typing import Iterable, Optional
from urllib.parse import urlparse

from nidhish.rule_updater.models import (
    AUTHORITY_RANK,
    ProposedRuleChange,
    RuleType,
    SourceAuthorityLevel,
    ValidationCheckResult,
    ValidationReport,
    VersionedTaxRule,
    compute_sha256,
)

# Exclusive authoritative Indian government source allowlist (no blogs/social/news)
AUTHORIZED_GOV_DOMAINS: tuple[str, ...] = (
    "incometax.gov.in",
    "incometaxindia.gov.in",
    "cbdt.gov.in",
    "finmin.nic.in",
    "indiabudget.gov.in",
    "egazette.gov.in",
    "pib.gov.in",
)

ALLOWED_APPLICABILITY: frozenset[str] = frozenset(
    {"INDIVIDUAL_RESIDENT", "INDIVIDUAL_ALL", "INDIVIDUAL_HUF", "SENIOR_CITIZEN"}
)

ALLOWED_UNITS: frozenset[str] = frozenset({"PERCENTAGE", "PAISE", "INDEX"})

_FY_RE = re.compile(r"^FY\s+(\d{4})-(\d{2})$")
_AY_RE = re.compile(r"^AY\s+(\d{4})-(\d{2})$")


def _parse_iso(value: str) -> Optional[date]:
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _is_authorized_domain(url: str) -> tuple[bool, str]:
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        return False, f"Invalid URL: {url}"
    host = parsed.netloc.lower().split(":")[0]
    for domain in AUTHORIZED_GOV_DOMAINS:
        if host == domain or host.endswith(f".{domain}"):
            return True, f"Verified authoritative domain: {host}"
    return False, f"Unauthorized source domain '{host}'. Only official government domains are allowed."


class RuleValidator:
    """Deterministic 7-check validation gate enforcing 'Never Blindly Trust AI'."""

    ENGINE_ID = "ValidationEngine-v2.0"

    def validate(
        self,
        proposal: ProposedRuleChange,
        existing_rules: Iterable[VersionedTaxRule] = (),
        seen_hashes: Iterable[str] = (),
    ) -> ValidationReport:
        proposal = proposal.with_hash()
        checks: list[ValidationCheckResult] = []

        # Check 1: Source Authenticity & SHA-256 Hash Integrity
        domain_ok, domain_msg = _is_authorized_domain(proposal.source_url)
        expected_hash = compute_sha256(proposal.raw_content)
        hash_ok = bool(proposal.raw_content.strip()) and proposal.content_hash == expected_hash
        duplicate = proposal.content_hash in set(seen_hashes)
        if not domain_ok:
            checks.append(ValidationCheckResult("source_authenticity", False, domain_msg))
        elif not hash_ok:
            checks.append(
                ValidationCheckResult("source_authenticity", False, "Content SHA-256 hash mismatch or empty document.")
            )
        elif duplicate:
            checks.append(
                ValidationCheckResult("source_authenticity", False, f"Duplicate document hash detected: {proposal.content_hash[:12]}...")
            )
        else:
            checks.append(ValidationCheckResult("source_authenticity", True, domain_msg))

        # Check 2: Effective Date & Publication Date Timeline
        eff = _parse_iso(proposal.effective_date)
        pub = _parse_iso(proposal.source_publication_date)
        exp = _parse_iso(proposal.expiry_date) if proposal.expiry_date else None
        if not eff or not pub:
            checks.append(ValidationCheckResult("effective_date", False, "Effective and publication dates must be valid ISO YYYY-MM-DD."))
        elif proposal.expiry_date and (not exp or exp < eff):
            checks.append(ValidationCheckResult("effective_date", False, "Expiry date must be valid and on/after effective date."))
        else:
            checks.append(ValidationCheckResult("effective_date", True, f"Valid dates (published {pub}, effective {eff})."))

        # Check 3: FY / AY Pairing Alignment (e.g. FY 2026-27 <-> AY 2027-28)
        fy_m = _FY_RE.match(proposal.financial_year.strip())
        ay_m = _AY_RE.match(proposal.assessment_year.strip())
        if not fy_m or not ay_m:
            checks.append(ValidationCheckResult("fy_ay_alignment", False, "FY/AY must follow 'FY YYYY-YY' and 'AY YYYY-YY' format."))
        else:
            fy_start = int(fy_m.group(1))
            fy_end_short = int(fy_m.group(2))
            ay_start = int(ay_m.group(1))
            ay_end_short = int(ay_m.group(2))
            if (fy_start + 1) % 100 != fy_end_short or ay_start != fy_start + 1 or (ay_start + 1) % 100 != ay_end_short:
                checks.append(
                    ValidationCheckResult(
                        "fy_ay_alignment",
                        False,
                        f"Mismatched FY/AY pairing: {proposal.financial_year} vs {proposal.assessment_year}.",
                    )
                )
            else:
                checks.append(
                    ValidationCheckResult("fy_ay_alignment", True, f"Aligned {proposal.financial_year} <-> {proposal.assessment_year}.")
                )

        # Check 4: Rule Type Taxonomy & Unit Schema
        if not isinstance(proposal.rule_type, RuleType) or proposal.unit not in ALLOWED_UNITS:
            checks.append(ValidationCheckResult("schema_taxonomy", False, f"Invalid rule_type or unit '{proposal.unit}'."))
        else:
            checks.append(ValidationCheckResult("schema_taxonomy", True, f"Known rule type {proposal.rule_type.value} ({proposal.unit})."))

        # Check 5: Numerical Bounds & Unit Consistency
        num_ok = True
        num_msg = f"Value {proposal.value} {proposal.unit} within bounds."
        if proposal.unit == "PERCENTAGE":
            if not (0.0 <= float(proposal.value) <= 100.0):
                num_ok = False
                num_msg = f"Percentage rate {proposal.value}% out of [0, 100] bounds."
        elif proposal.unit == "PAISE":
            if not isinstance(proposal.value, int) or isinstance(proposal.value, bool) or proposal.value < 0:
                num_ok = False
                num_msg = f"Monetary limit must be a non-negative integer in paise, got {proposal.value!r}."
        elif proposal.unit == "INDEX":
            if float(proposal.value) <= 0:
                num_ok = False
                num_msg = f"Index value must be positive, got {proposal.value}."
        checks.append(ValidationCheckResult("numerical_bounds", num_ok, num_msg))

        # Check 6: Conflict & Statutory Hierarchy Detection
        conflict_ok = True
        conflict_msg = "No statutory hierarchy conflicts detected."
        prop_rank = AUTHORITY_RANK.get(proposal.authority_level, 0)
        for existing in existing_rules:
            if not existing.is_active:
                continue
            if existing.rule_id == proposal.rule_id and existing.financial_year == proposal.financial_year:
                try:
                    existing_rank = AUTHORITY_RANK[SourceAuthorityLevel(existing.authority_level)]
                except (KeyError, ValueError):
                    existing_rank = 1
                if prop_rank < existing_rank:
                    conflict_ok = False
                    conflict_msg = (
                        f"Lower authority '{proposal.authority_level.value}' cannot override active "
                        f"'{existing.authority_level}' rule {existing.rule_id}."
                    )
                    break
        checks.append(ValidationCheckResult("conflict_hierarchy", conflict_ok, conflict_msg))

        # Check 7: Personal Tax Applicability Scope
        if proposal.applicability not in ALLOWED_APPLICABILITY:
            checks.append(
                ValidationCheckResult(
                    "applicability_scope",
                    False,
                    f"Applicability '{proposal.applicability}' is outside FinPilot personal/HUF scope.",
                )
            )
        else:
            checks.append(
                ValidationCheckResult("applicability_scope", True, f"In-scope applicability: {proposal.applicability}.")
            )

        errors = tuple(c.message for c in checks if not c.passed)
        payload = json.dumps(
            {"proposal": proposal.to_dict(), "checks": [(c.check_name, c.passed) for c in checks]},
            sort_keys=True,
        )
        checksum = f"sha256:{compute_sha256(payload)[:24]}"
        return ValidationReport(
            passed=len(errors) == 0,
            checks=tuple(checks),
            checksum=checksum,
            errors=errors,
        )
