import unittest

from nidhish.rule_updater import (
    ProposedRuleChange,
    RuleType,
    RuleValidator,
    SourceAuthorityLevel,
    VersionedRuleStore,
)


def _sample_proposal(**overrides) -> ProposedRuleChange:
    base = dict(
        rule_id="RULE_SEC_112A_LTCG_EXEMPT",
        rule_type=RuleType.LTCG_EXEMPTION,
        description="Updated 112A LTCG exemption limit",
        financial_year="FY 2026-27",
        assessment_year="AY 2027-28",
        effective_date="2026-04-01",
        value=15_000_000,
        unit="PAISE",
        source_url="https://egazette.gov.in/notification/2026/112a",
        source_document="Finance Act 2026 Notification 45/2026",
        source_publication_date="2026-03-28",
        raw_content="Gazette official notification updating Section 112A exemption to Rs 1,50,000.",
        authority_level=SourceAuthorityLevel.ACT,
    )
    base.update(overrides)
    return ProposedRuleChange(**base)


class TestRuleUpdater(unittest.TestCase):
    def test_blocks_unverified_blog_domain(self):
        v = RuleValidator()
        rep = v.validate(_sample_proposal(source_url="https://random-tax-blog.com/news"))
        self.assertFalse(rep.passed)
        self.assertTrue(any("Unauthorized source domain" in e for e in rep.errors))

    def test_blocks_mismatched_fy_ay_and_out_of_bounds_rate(self):
        v = RuleValidator()
        rep = v.validate(
            _sample_proposal(
                assessment_year="AY 2029-30",
                rule_type=RuleType.STCG_RATE,
                unit="PERCENTAGE",
                value=150.0,
            )
        )
        self.assertFalse(rep.passed)
        self.assertTrue(any("Mismatched FY/AY" in e for e in rep.errors))
        self.assertTrue(any("out of [0, 100]" in e for e in rep.errors))

    def test_blocks_lower_authority_overriding_act(self):
        store = VersionedRuleStore(":memory:")
        p1, r1 = store.propose(_sample_proposal(authority_level=SourceAuthorityLevel.ACT))
        self.assertTrue(r1.passed)
        store.approve(p1)
        _, r2 = store.propose(
            _sample_proposal(
                authority_level=SourceAuthorityLevel.CIRCULAR,
                raw_content="Circular attempting to override Act.",
            )
        )
        self.assertFalse(r2.passed)
        self.assertTrue(any("cannot override" in e for e in r2.errors))
        store.close()

    def test_propose_approve_duplicate_detection_and_rollback(self):
        store = VersionedRuleStore(":memory:")
        p1, r1 = store.propose(_sample_proposal(value=15_000_000, raw_content="Doc v1"))
        self.assertTrue(r1.passed)
        v1 = store.approve(p1)
        self.assertEqual(v1.rule_version, "v1.0")

        # Duplicate hash must be rejected
        _, dup = store.propose(_sample_proposal(value=15_000_000, raw_content="Doc v1"))
        self.assertFalse(dup.passed)
        self.assertTrue(any("Duplicate document hash" in e for e in dup.errors))

        # Second version committed, then rolled back
        p2, r2 = store.propose(_sample_proposal(value=17_500_000, raw_content="Doc v2"))
        self.assertTrue(r2.passed)
        v2 = store.approve(p2)
        self.assertEqual(v2.rule_version, "v1.1")
        self.assertEqual(store.get_effective_rule("RULE_SEC_112A_LTCG_EXEMPT", "FY 2026-27").value, 17_500_000)

        restored = store.rollback("RULE_SEC_112A_LTCG_EXEMPT", "FY 2026-27")
        self.assertEqual(restored.value, 15_000_000)
        actions = [a.action for a in store.get_audit_log()]
        self.assertIn("ROLLBACK", actions)
        self.assertIn("COMMIT", actions)
        self.assertIn("REJECT", actions)
        store.close()


if __name__ == "__main__":
    unittest.main()
