# Qualifier correction audit

Date: 2026-09-18

## Scope

This audit verifies three reported decision defects in Phase B2: declarations on honour treated as blockers, incomplete date validation, and an overall decision rule that made `go` practically unreachable.

## Findings and corrections

| Finding | Previous effect | Correction | Verification |
| --- | --- | --- | --- |
| Declaration on honour treated as missing company evidence | Created a false eliminatory blocker even though the bidder prepares and signs it for the offer | Classified it as a submission action. It remains visible until generated, dated, signed, and attached, without failing eligibility | Unit test confirms `needs_review` plus `generate_sign_and_attach`, with no eligibility blocker |
| Issue date ignored | A certificate created after the tender deadline could be accepted | Every dated document now checks `issuedAt <= deadline <= expiresAt`; recency requirements also check the three-month window | Unit tests cover a future-issued tax certificate and a certificate that was historically valid |
| Composite dossier checked presence only | One invalid document inside a multi-document requirement could pass | Every found document is date-validated and every required non-generated document must exist | Unit tests cover invalid and valid composite dossiers |
| Every mandatory review prevented `go` | Contract commitments and preparation tasks forced the overall result to `needs_review` | Requirements are classified as eligibility, submission document, contract commitment, scored technical, or informational. The decision uses eliminatory eligibility only | Unit test reaches `go` while retaining a mandatory contract action |
| One score mixed eligibility and preparation | Users could not distinguish bid suitability from work remaining | The result now stores and displays an eligibility score, readiness score, and explicit action list | Contract, migration, repository mapping, and React UI updated |

## Decision rules after correction

- `no_go`: at least one eliminatory eligibility criterion is proven `not_satisfied`.
- `needs_review`: no proven blocker exists, but at least one eliminatory eligibility criterion is still `unknown` or `needs_review`.
- `go`: all eliminatory eligibility criteria have passed. Preparation and contract actions may remain and are shown separately.

`go` means the opportunity is eligible to pursue. It does not mean the submission package is finished; the readiness score and action list show the remaining work.

## Legal reference used

The declaration handling was checked against Morocco's official public-procurement forms in [Bulletin officiel no. 7222](https://www.sgg.gov.ma/BO/FR/2873/2023/BO_7222_fr.pdf), which present the declaration on honour as a bidder-completed, dated, and signed submission document.
