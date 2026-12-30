"""Zero-PII redaction vault and prohibited-credential guard."""

from nidhish.security.pii_scrubber import (
    PIIScrubber,
    ProhibitedCredentialError,
    RedactionResult,
    assert_no_prohibited_credentials,
)

__all__ = [
    "PIIScrubber",
    "ProhibitedCredentialError",
    "RedactionResult",
    "assert_no_prohibited_credentials",
]
