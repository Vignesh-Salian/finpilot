from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Callable, Optional

from nidhish.rule_updater.models import SourceAuthorityLevel, ValidationReport
from nidhish.rule_updater.parser import RegulatoryRuleParser
from nidhish.rule_updater.store import VersionedRuleStore


@dataclass(frozen=True)
class SourceDocumentItem:
    source_url: str
    source_document: str
    publication_date: str
    content: str
    authority_level: SourceAuthorityLevel = SourceAuthorityLevel.CIRCULAR


@dataclass(frozen=True)
class MonitorRunResult:
    status: str  # "OK" | "DEGRADED_FAIL_SAFE"
    fetched_count: int
    proposals_created: int
    validation_passed: int
    validation_failed: int
    warning: Optional[str]
    ran_at: str
    proposal_ids: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, object]:
        d = asdict(self)
        d["proposal_ids"] = list(self.proposal_ids)
        return d


@dataclass(frozen=True)
class UserImpactNotification:
    title: str
    summary: str
    effective_date: str
    rule_id: str
    previous_value_paise: int
    new_value_paise: int
    estimated_tax_delta_paise: int  # negative means tax saved
    official_citation: str
    advisory_note: str = (
        "Estimate for educational guidance only. Please verify during annual filing with a qualified Chartered Accountant."
    )

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


class OfficialSourceMonitor:
    """Fail-safe watcher over official CBDT/Gazette feeds.

    If a government portal experiences downtime, existing verified rules remain untouched
    and the monitor records a DEGRADED_FAIL_SAFE health warning.
    """

    def __init__(
        self,
        store: VersionedRuleStore,
        parser: Optional[RegulatoryRuleParser] = None,
    ) -> None:
        self.store = store
        self.parser = parser or RegulatoryRuleParser()
        self.last_run: Optional[MonitorRunResult] = None

    def run_once(self, fetcher: Callable[[], list[SourceDocumentItem]]) -> MonitorRunResult:
        now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        try:
            docs = fetcher()
        except Exception as exc:
            result = MonitorRunResult(
                status="DEGRADED_FAIL_SAFE",
                fetched_count=0,
                proposals_created=0,
                validation_passed=0,
                validation_failed=0,
                warning=f"Official source unreachable ({type(exc).__name__}: {exc}). Retained cached verified rules.",
                ran_at=now,
            )
            self.last_run = result
            return result

        passed = 0
        failed = 0
        pids: list[str] = []
        for doc in docs:
            try:
                proposal = self.parser.parse_document(
                    text=doc.content,
                    source_url=doc.source_url,
                    source_document=doc.source_document,
                    publication_date=doc.publication_date,
                    authority_level=doc.authority_level,
                )
                pid, report = self.store.propose(proposal)
                pids.append(pid)
                if report.passed:
                    passed += 1
                else:
                    failed += 1
            except ValueError:
                failed += 1

        result = MonitorRunResult(
            status="OK",
            fetched_count=len(docs),
            proposals_created=len(pids),
            validation_passed=passed,
            validation_failed=failed,
            warning=None,
            ran_at=now,
            proposal_ids=tuple(pids),
        )
        self.last_run = result
        return result


class RuleImpactNotifier:
    """Computes personalized user tax deltas when a statutory rule threshold changes."""

    @staticmethod
    def compute_ltcg_112a_exemption_impact(
        realized_ltcg_paise: int,
        old_exemption_paise: int,
        new_exemption_paise: int,
        effective_date: str,
        official_citation: str,
        ltcg_rate_percent: float = 12.5,
        cess_percent: float = 4.0,
    ) -> UserImpactNotification:
        old_taxable = max(0, realized_ltcg_paise - old_exemption_paise)
        new_taxable = max(0, realized_ltcg_paise - new_exemption_paise)
        factor = (ltcg_rate_percent / 100.0) * (1.0 + cess_percent / 100.0)
        old_tax = round(old_taxable * factor)
        new_tax = round(new_taxable * factor)
        delta = new_tax - old_tax
        direction = "reduces" if delta <= 0 else "increases"
        return UserImpactNotification(
            title="Official Tax Rule Update: Section 112A LTCG Exemption Revised",
            summary=(
                f"Annual LTCG exemption revised from ₹{old_exemption_paise // 100:,} to "
                f"₹{new_exemption_paise // 100:,}. This {direction} your estimated tax by "
                f"₹{abs(delta) // 100:,}."
            ),
            effective_date=effective_date,
            rule_id="RULE_SEC_112A_LTCG_EXEMPT",
            previous_value_paise=old_exemption_paise,
            new_value_paise=new_exemption_paise,
            estimated_tax_delta_paise=delta,
            official_citation=official_citation,
        )
