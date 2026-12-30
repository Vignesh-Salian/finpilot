import unittest

from nidhish.rule_updater.models import SourceAuthorityLevel
from nidhish.rule_updater.monitor import (
    OfficialSourceMonitor,
    RuleImpactNotifier,
    SourceDocumentItem,
)
from nidhish.rule_updater.store import VersionedRuleStore
from nidhish.tax_engine.rules import rupees


class TestRuleMonitor(unittest.TestCase):
    def test_fail_safe_preserves_verified_rules_on_outage(self):
        store = VersionedRuleStore(":memory:")
        before_count = len(store.list_rules())
        monitor = OfficialSourceMonitor(store)

        def failing_fetch():
            raise ConnectionError("egazette.gov.in timed out")

        res = monitor.run_once(failing_fetch)
        self.assertEqual(res.status, "DEGRADED_FAIL_SAFE")
        self.assertIn("Retained cached verified rules", res.warning or "")
        self.assertEqual(len(store.list_rules()), before_count)
        store.close()

    def test_monitor_parses_valid_gazette_and_queues_for_approval(self):
        store = VersionedRuleStore(":memory:")
        monitor = OfficialSourceMonitor(store)
        docs = [
            SourceDocumentItem(
                source_url="https://egazette.gov.in/2026/ltcg-update",
                source_document="Gazette Notification No. 45/2026",
                publication_date="2026-03-28",
                content="For FY 2026-27 effective 2026-04-01, Section 112A exemption threshold is Rs 1,50,000.",
                authority_level=SourceAuthorityLevel.GAZETTE,
            )
        ]
        res = monitor.run_once(lambda: docs)
        self.assertEqual(res.status, "OK")
        self.assertEqual(res.validation_passed, 1)
        self.assertEqual(len(res.proposal_ids), 1)
        # Verify it is queued (not auto-committed)
        self.assertIsNone(store.get_effective_rule("RULE_SEC_112A_LTCG_EXEMPT", "FY 2026-27"))
        store.approve(res.proposal_ids[0])
        self.assertEqual(
            store.get_effective_rule("RULE_SEC_112A_LTCG_EXEMPT", "FY 2026-27").value,
            rupees(150_000),
        )
        store.close()

    def test_impact_notifier_computes_exact_tax_saving(self):
        note = RuleImpactNotifier.compute_ltcg_112a_exemption_impact(
            realized_ltcg_paise=rupees(180_000),
            old_exemption_paise=rupees(100_000),
            new_exemption_paise=rupees(125_000),
            effective_date="2024-07-23",
            official_citation="Finance (No. 2) Act, 2024",
        )
        # Tax saving on ₹25,000 * 12.5% * 1.04 = ₹3,250
        self.assertEqual(note.estimated_tax_delta_paise, -rupees(3_250))


if __name__ == "__main__":
    unittest.main()
