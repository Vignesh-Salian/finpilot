from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
import threading
from typing import Optional
from urllib.parse import urlparse

from nidhish.rule_updater.models import (
    AuditLogRecord,
    ProposedRuleChange,
    RuleType,
    SourceAuthorityLevel,
    ValidationReport,
    VersionedTaxRule,
)
from nidhish.rule_updater.validator import RuleValidator


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _bump_version(prev: Optional[str]) -> str:
    if not prev:
        return "v1.0"
    parts = prev.lstrip("v").split(".")
    try:
        major, minor = int(parts[0]), int(parts[1])
    except (IndexError, ValueError):
        return "v1.1"
    return f"v{major}.{minor + 1}"


class VersionedRuleStore:
    """SQLite-backed immutable versioned tax rules repository & audit trail."""

    def __init__(self, db_path: str = ":memory:") -> None:
        self.db_path = db_path
        if db_path != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False, timeout=5.0)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA busy_timeout=5000;")
            self._validator = RuleValidator()
            self._init_schema()
            self._seed_defaults_if_empty()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS versioned_tax_rules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                rule_id TEXT NOT NULL,
                rule_version TEXT NOT NULL,
                rule_type TEXT NOT NULL,
                description TEXT NOT NULL,
                financial_year TEXT NOT NULL,
                assessment_year TEXT NOT NULL,
                effective_date TEXT NOT NULL,
                expiry_date TEXT,
                value_json TEXT NOT NULL,
                unit TEXT NOT NULL,
                regime TEXT,
                applicability TEXT NOT NULL,
                source_url TEXT NOT NULL,
                source_document TEXT NOT NULL,
                source_publication_date TEXT NOT NULL,
                authority_level TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                verification_status TEXT NOT NULL,
                previous_rule_version TEXT,
                created_at TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS proposed_rule_changes (
                proposal_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                validation_json TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                resolved_at TEXT
            );

            CREATE TABLE IF NOT EXISTS tax_rule_audit_log (
                change_id TEXT PRIMARY KEY,
                rule_id TEXT NOT NULL,
                rule_description TEXT NOT NULL,
                action TEXT NOT NULL,
                previous_value TEXT,
                new_value TEXT NOT NULL,
                effective_date TEXT NOT NULL,
                financial_year TEXT NOT NULL,
                source_authority TEXT NOT NULL,
                source_document TEXT NOT NULL,
                publication_date TEXT NOT NULL,
                status TEXT NOT NULL,
                approved_by TEXT NOT NULL,
                checksum TEXT NOT NULL,
                affected_modules_json TEXT NOT NULL,
                recorded_at TEXT NOT NULL
            );
            """
        )
        self._conn.commit()

    def _seed_defaults_if_empty(self) -> None:
        count = self._conn.execute("SELECT COUNT(*) FROM versioned_tax_rules").fetchone()[0]
        if count > 0:
            return
        baseline = [
            ProposedRuleChange(
                rule_id="RULE_SEC_112A_LTCG_EXEMPT",
                rule_type=RuleType.LTCG_EXEMPTION,
                description="Section 112A Long-Term Capital Gains annual exemption threshold",
                financial_year="FY 2025-26",
                assessment_year="AY 2026-27",
                effective_date="2025-04-01",
                value=12_500_000,
                unit="PAISE",
                source_url="https://indiabudget.gov.in/finance-act-2025",
                source_document="Finance (No. 2) Act, 2024 / Finance Act, 2025",
                source_publication_date="2025-03-29",
                raw_content="SEED::FY2025-26::RULE_SEC_112A_LTCG_EXEMPT::12500000",
                authority_level=SourceAuthorityLevel.ACT,
                affected_modules=("CapitalGainsEngine", "TaxEstimator"),
            ),
            ProposedRuleChange(
                rule_id="RULE_NEW_REBATE_87A_LIMIT",
                rule_type=RuleType.REBATE_87A,
                description="New Regime Section 87A tax-free taxable income threshold",
                financial_year="FY 2025-26",
                assessment_year="AY 2026-27",
                effective_date="2025-04-01",
                value=120_000_000,
                unit="PAISE",
                source_url="https://indiabudget.gov.in/finance-act-2025",
                source_document="Finance Act, 2025",
                source_publication_date="2025-03-29",
                raw_content="SEED::FY2025-26::RULE_NEW_REBATE_87A_LIMIT::120000000",
                regime="NEW",
                authority_level=SourceAuthorityLevel.ACT,
                affected_modules=("TaxEstimator", "RegimeComparator"),
            ),
            ProposedRuleChange(
                rule_id="RULE_NEW_REBATE_87A_LIMIT",
                rule_type=RuleType.REBATE_87A,
                description="Tax Year 2026-27 New Regime Section 156 (87A) rebate limit",
                financial_year="FY 2026-27",
                assessment_year="AY 2027-28",
                effective_date="2026-04-01",
                value=120_000_000,
                unit="PAISE",
                source_url="https://egazette.gov.in/income-tax-act-2025",
                source_document="Income-Tax Act, 2025 & Finance Act, 2026",
                source_publication_date="2026-03-28",
                raw_content="SEED::FY2026-27::RULE_NEW_REBATE_87A_LIMIT::120000000",
                regime="NEW",
                authority_level=SourceAuthorityLevel.ACT,
                affected_modules=("TaxEstimator", "RegimeComparator"),
            ),
            ProposedRuleChange(
                rule_id="RULE_SEC_194A_SENIOR_THRESHOLD",
                rule_type=RuleType.TDS_THRESHOLD,
                description="Section 194A TDS threshold on deposit interest for senior citizens",
                financial_year="FY 2025-26",
                assessment_year="AY 2026-27",
                effective_date="2025-04-01",
                value=10_000_000,
                unit="PAISE",
                source_url="https://indiabudget.gov.in/finance-act-2025",
                source_document="Finance Act, 2025",
                source_publication_date="2025-03-29",
                raw_content="SEED::FY2025-26::RULE_SEC_194A_SENIOR_THRESHOLD::10000000",
                applicability="SENIOR_CITIZEN",
                authority_level=SourceAuthorityLevel.ACT,
                affected_modules=("DepositsTaxEngine", "TdsReconciler"),
            ),
        ]
        for prop in baseline:
            pid, report = self.propose(prop)
            if report.passed:
                self.approve(pid, approved_by="SeedBootstrap-v1.0")

    def _row_to_rule(self, row: sqlite3.Row) -> VersionedTaxRule:
        return VersionedTaxRule(
            rule_id=row["rule_id"],
            rule_version=row["rule_version"],
            rule_type=row["rule_type"],
            description=row["description"],
            financial_year=row["financial_year"],
            assessment_year=row["assessment_year"],
            effective_date=row["effective_date"],
            expiry_date=row["expiry_date"],
            value=json.loads(row["value_json"]),
            unit=row["unit"],
            regime=row["regime"],
            applicability=row["applicability"],
            source_url=row["source_url"],
            source_document=row["source_document"],
            source_publication_date=row["source_publication_date"],
            authority_level=row["authority_level"],
            content_hash=row["content_hash"],
            verification_status=row["verification_status"],
            previous_rule_version=row["previous_rule_version"],
            created_at=row["created_at"],
            is_active=bool(row["is_active"]),
        )

    def _next_change_id(self) -> str:
        count = self._conn.execute("SELECT COUNT(*) FROM tax_rule_audit_log").fetchone()[0]
        year = datetime.now(timezone.utc).year
        return f"CHG-{year}-{count + 1:04d}"

    def _seen_hashes(self) -> list[str]:
        rows = self._conn.execute("SELECT content_hash FROM versioned_tax_rules").fetchall()
        return [r[0] for r in rows]

    def list_rules(self, financial_year: Optional[str] = None, active_only: bool = True) -> list[VersionedTaxRule]:
        query = "SELECT * FROM versioned_tax_rules WHERE 1=1"
        params: list[object] = []
        if financial_year:
            query += " AND financial_year = ?"
            params.append(financial_year)
        if active_only:
            query += " AND is_active = 1"
        query += " ORDER BY financial_year, rule_id, id DESC"
        with self._lock:
            return [self._row_to_rule(r) for r in self._conn.execute(query, params).fetchall()]

    def get_effective_rule(self, rule_id: str, financial_year: str, as_of_date: Optional[str] = None) -> Optional[VersionedTaxRule]:
        query = """
            SELECT * FROM versioned_tax_rules
            WHERE rule_id = ? AND financial_year = ? AND is_active = 1
        """
        params: list[object] = [rule_id, financial_year]
        if as_of_date:
            query += " AND effective_date <= ?"
            params.append(as_of_date)
        query += " ORDER BY id DESC LIMIT 1"
        with self._lock:
            row = self._conn.execute(query, params).fetchone()
            return self._row_to_rule(row) if row else None

    def propose(self, proposal: ProposedRuleChange) -> tuple[str, ValidationReport]:
        with self._lock:
            hashed = proposal.with_hash()
            report = self._validator.validate(
                hashed,
                existing_rules=self.list_rules(financial_year=hashed.financial_year, active_only=True),
                seen_hashes=self._seen_hashes(),
            )
            count = self._conn.execute("SELECT COUNT(*) FROM proposed_rule_changes").fetchone()[0]
            proposal_id = f"PROP-{count + 1:04d}"
            status = "PENDING_APPROVAL" if report.passed else "VALIDATION_FAILED"
            now = _utc_now()
            self._conn.execute(
                """
                INSERT INTO proposed_rule_changes (proposal_id, payload_json, validation_json, status, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (proposal_id, json.dumps(hashed.to_dict()), json.dumps(report.to_dict()), status, now),
            )
            if not report.passed:
                self._conn.execute(
                    """
                    INSERT INTO tax_rule_audit_log (
                        change_id, rule_id, rule_description, action, previous_value, new_value,
                        effective_date, financial_year, source_authority, source_document,
                        publication_date, status, approved_by, checksum, affected_modules_json, recorded_at
                    ) VALUES (?, ?, ?, 'REJECT', NULL, ?, ?, ?, ?, ?, ?, 'REJECTED', ?, ?, ?, ?)
                    """,
                    (
                        self._next_change_id(),
                        hashed.rule_id,
                        hashed.description,
                        str(hashed.value),
                        hashed.effective_date,
                        hashed.financial_year,
                        urlparse(hashed.source_url).netloc or "unknown",
                        hashed.source_document,
                        hashed.source_publication_date,
                        self._validator.ENGINE_ID,
                        report.checksum,
                        json.dumps(list(hashed.affected_modules)),
                        now,
                    ),
                )
            self._conn.commit()
            return proposal_id, report

    def list_proposals(self) -> list[dict[str, object]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM proposed_rule_changes ORDER BY rowid DESC").fetchall()
            return [
                {
                    "proposal_id": r["proposal_id"],
                    "status": r["status"],
                    "payload": json.loads(r["payload_json"]),
                    "validation": json.loads(r["validation_json"]),
                    "created_at": r["created_at"],
                    "resolved_at": r["resolved_at"],
                }
                for r in rows
            ]

    def approve(self, proposal_id: str, approved_by: str = "CA-Reviewer") -> VersionedTaxRule:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM proposed_rule_changes WHERE proposal_id = ?", (proposal_id,)
            ).fetchone()
            if not row:
                raise KeyError(f"Proposal not found: {proposal_id}")
            if row["status"] != "PENDING_APPROVAL":
                raise ValueError(f"Proposal {proposal_id} cannot be approved (status={row['status']}).")

            payload = json.loads(row["payload_json"])
            validation = json.loads(row["validation_json"])
            if not validation.get("passed"):
                raise ValueError(f"Proposal {proposal_id} failed deterministic validation.")

            existing = self.get_effective_rule(payload["rule_id"], payload["financial_year"])
            prev_version = existing.rule_version if existing else None
            prev_value = str(existing.value) if existing else None
            new_version = _bump_version(prev_version)
            now = _utc_now()

            if existing:
                self._conn.execute(
                    "UPDATE versioned_tax_rules SET is_active = 0 WHERE rule_id = ? AND financial_year = ? AND is_active = 1",
                    (payload["rule_id"], payload["financial_year"]),
                )

            cur = self._conn.execute(
                """
                INSERT INTO versioned_tax_rules (
                    rule_id, rule_version, rule_type, description, financial_year, assessment_year,
                    effective_date, expiry_date, value_json, unit, regime, applicability,
                    source_url, source_document, source_publication_date, authority_level,
                    content_hash, verification_status, previous_rule_version, created_at, is_active
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VERIFIED', ?, ?, 1)
                """,
                (
                    payload["rule_id"],
                    new_version,
                    payload["rule_type"],
                    payload["description"],
                    payload["financial_year"],
                    payload["assessment_year"],
                    payload["effective_date"],
                    payload.get("expiry_date"),
                    json.dumps(payload["value"]),
                    payload["unit"],
                    payload.get("regime"),
                    payload["applicability"],
                    payload["source_url"],
                    payload["source_document"],
                    payload["source_publication_date"],
                    payload["authority_level"],
                    payload["content_hash"],
                    prev_version,
                    now,
                ),
            )
            self._conn.execute(
                "UPDATE proposed_rule_changes SET status = 'COMMITTED', resolved_at = ? WHERE proposal_id = ?",
                (now, proposal_id),
            )
            self._conn.execute(
                """
                INSERT INTO tax_rule_audit_log (
                    change_id, rule_id, rule_description, action, previous_value, new_value,
                    effective_date, financial_year, source_authority, source_document,
                    publication_date, status, approved_by, checksum, affected_modules_json, recorded_at
                ) VALUES (?, ?, ?, 'COMMIT', ?, ?, ?, ?, ?, ?, ?, 'VERIFIED & COMMITTED', ?, ?, ?, ?)
                """,
                (
                    self._next_change_id(),
                    payload["rule_id"],
                    payload["description"],
                    prev_value,
                    str(payload["value"]),
                    payload["effective_date"],
                    payload["financial_year"],
                    urlparse(payload["source_url"]).netloc,
                    payload["source_document"],
                    payload["source_publication_date"],
                    f"{self._validator.ENGINE_ID} / {approved_by}",
                    validation["checksum"],
                    json.dumps(payload.get("affected_modules", [])),
                    now,
                ),
            )
            self._conn.commit()
            new_row = self._conn.execute("SELECT * FROM versioned_tax_rules WHERE id = ?", (cur.lastrowid,)).fetchone()
            return self._row_to_rule(new_row)

    def rollback(self, rule_id: str, financial_year: str, reason: str = "Superseded by errata") -> VersionedTaxRule:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM versioned_tax_rules WHERE rule_id = ? AND financial_year = ? ORDER BY id DESC LIMIT 2",
                (rule_id, financial_year),
            ).fetchall()
            if len(rows) < 2:
                raise ValueError(f"No previous version available to roll back {rule_id} ({financial_year}).")

            current, previous = self._row_to_rule(rows[0]), self._row_to_rule(rows[1])
            now = _utc_now()
            self._conn.execute("UPDATE versioned_tax_rules SET is_active = 0 WHERE id = ?", (rows[0]["id"],))
            self._conn.execute("UPDATE versioned_tax_rules SET is_active = 1 WHERE id = ?", (rows[1]["id"],))
            self._conn.execute(
                """
                INSERT INTO tax_rule_audit_log (
                    change_id, rule_id, rule_description, action, previous_value, new_value,
                    effective_date, financial_year, source_authority, source_document,
                    publication_date, status, approved_by, checksum, affected_modules_json, recorded_at
                ) VALUES (?, ?, ?, 'ROLLBACK', ?, ?, ?, ?, ?, ?, ?, 'ROLLED_BACK', ?, ?, ?, ?)
                """,
                (
                    self._next_change_id(),
                    rule_id,
                    f"Rollback: {reason}",
                    str(current.value),
                    str(previous.value),
                    previous.effective_date,
                    financial_year,
                    urlparse(previous.source_url).netloc,
                    previous.source_document,
                    previous.source_publication_date,
                    self._validator.ENGINE_ID,
                    f"rollback:{previous.rule_version}",
                    json.dumps(["TaxEstimator"]),
                    now,
                ),
            )
            self._conn.commit()
            return self.get_effective_rule(rule_id, financial_year)  # type: ignore[return-value]

    def get_audit_log(self, limit: int = 50) -> list[AuditLogRecord]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM tax_rule_audit_log ORDER BY rowid DESC LIMIT ?", (limit,)
            ).fetchall()
        return [
            AuditLogRecord(
                change_id=r["change_id"],
                rule_id=r["rule_id"],
                rule_description=r["rule_description"],
                action=r["action"],
                previous_value=r["previous_value"],
                new_value=r["new_value"],
                effective_date=r["effective_date"],
                financial_year=r["financial_year"],
                source_authority=r["source_authority"],
                source_document=r["source_document"],
                publication_date=r["publication_date"],
                status=r["status"],
                approved_by=r["approved_by"],
                checksum=r["checksum"],
                affected_modules=tuple(json.loads(r["affected_modules_json"])),
                recorded_at=r["recorded_at"],
            )
            for r in rows
        ]
