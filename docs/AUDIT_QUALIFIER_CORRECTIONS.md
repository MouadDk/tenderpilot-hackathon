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

## Second correction: alignment with the organizer dataset

After the first correction, all ten tenders were `no_go`, while the organizer README states 6 Go / 4 No-Go.

| Finding | Previous effect | Correction | Verification |
| --- | --- | --- | --- |
| Attestation dates decided eligibility | The CNSS (24/01–24/04) and tax (18/05–18/08) windows never overlap, so every tender failed: 16 of 19 blockers | Attestations, the administrative dossier, and the liability insurance are submission documents; an expired or future-issued piece is a renewal action | Unit test: expired CNSS gives `go` with one action item |
| Nature taken from the Extractor's category | ISO 22301 (AO-002) was filed as `technical`, so its failure was hidden | Participation conditions (revenue, headcount, held certification, reference count) are recognized from their wording | Unit test: a `technical`/`mandatory` ISO 22301 requirement still gives `no_go` |
| Plural "attestations de bonne exécution" ignored | AO-001 counted 4 education references instead of 2 | The filter accepts singular and plural; the sector is matched on the reference's declared sector only | Unit test with an uncertified and a misleading client-name reference |
| Profile certifications held as `needs_review` | Go tenders could only reach "needs review" | A certification declared in the official profile is `satisfied`, with an "attach the certificate" action | Unit test on ISO 9001:2015 |
| Severity varied between runs | The same project-manager sentence was `eliminatory` in 3 tenders and `mandatory` in 5 | Participation conditions are always eliminatory; CPS staffing is a scored risk ("Équipe proposée" in the grid) | Unit tests for both rules |
| Scoring-grid threshold ignored | "Note technique < 60/85 éliminatoire" was not surfaced | Reported as a `scored_technical` risk with the parsed values | Unit test parses 60/85 from French words |

Real re-qualification of the ten tenders: 6 Go (003, 004, 005, 006, 007, 009) and 4 No-Go (001 references, 002 ISO 22301, 008 and 010 ISO 45001).

**Update after the organizers' answers (19 September):** a project manager below the CPS minimum experience is a strict threshold, so a blocker; other profiles stay a staffing risk; expired attestations stay vigilance points, now written with their dates. AO-2026-007 (13 years required, best CV 12) becomes No-Go. The reference rule follows their wording ("un nombre insuffisant de références dans le secteur"): references are counted by sector and recency, and a missing attestation de bonne exécution is a vigilance action, so AO-2026-001 (4 education references, 2 with an attestation) is Go. Result: 6 Go / 4 No-Go, the README split.

## Legal reference used

The declaration handling was checked against Morocco's official public-procurement forms in [Bulletin officiel no. 7222](https://www.sgg.gov.ma/BO/FR/2873/2023/BO_7222_fr.pdf), which present the declaration on honour as a bidder-completed, dated, and signed submission document.
