import unittest

from nidhish.security import PIIScrubber, ProhibitedCredentialError


class TestPIIScrubber(unittest.TestCase):
    def test_masks_and_restores_all_indian_identifiers(self):
        raw = (
            "Hi Nidhish, PAN ABCDE1234F, Aadhaar 1234 5678 9012, "
            "Account 50100123456789 IFSC HDFC0001234, phone +91 9876543210, "
            "UPI nidhi@okhdfcbank, Survey No. 42/A."
        )
        scrubber = PIIScrubber()
        res = scrubber.scrub(raw, extra_names=["Nidhish"])
        self.assertNotIn("ABCDE1234F", res.scrubbed_text)
        self.assertNotIn("1234 5678 9012", res.scrubbed_text)
        self.assertNotIn("50100123456789", res.scrubbed_text)
        self.assertNotIn("9876543210", res.scrubbed_text)
        self.assertNotIn("nidhi@okhdfcbank", res.scrubbed_text)
        self.assertNotIn("Nidhish", res.scrubbed_text)
        self.assertGreaterEqual(res.total_redactions, 7)

        restored = scrubber.restore(res.scrubbed_text, res.replacements)
        self.assertEqual(restored, raw)

    def test_blocks_prohibited_credentials(self):
        scrubber = PIIScrubber()
        for bad in [
            "my UPI PIN is 1234",
            "ATM PIN: 9988",
            "card CVV = 456",
            "OTP is 123456",
            "net banking password: secretValue1",
        ]:
            with self.assertRaises(ProhibitedCredentialError):
                scrubber.scrub(bad)


if __name__ == "__main__":
    unittest.main()
