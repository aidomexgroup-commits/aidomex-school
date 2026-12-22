# BIG SCHOOLS Legal Documents

The public legal documents are served from `client/public/legal/` and rendered in the application at `/legal/:docId`.

Owner and provider: **Aidomex Group Ltd** (https://www.aidomexgroup.com).

Documents (version 1.0, effective 22 December 2026):

- Terms and Conditions — `/legal/terms`
- Privacy Policy — `/legal/privacy`
- School Service Agreement — `/legal/service_agreement`
- Data Processing Agreement — `/legal/dpa`
- Acceptable Use Policy — `/legal/acceptable_use`
- Child and Learner Data Protection Notice — `/legal/child_data`
- Cookie Policy — `/legal/cookie`
- Support and Service Availability Policy — `/legal/support`

## Legal review flag
All documents are **flagged for review by qualified Ugandan legal counsel** before they are treated as approved legal instruments. The drafts translate obligations from the Data Protection and Privacy Act, 2019, the Data Protection and Privacy Regulations, 2021, the Electronic Transactions Act, 2011 and the Electronic Signatures Act, 2011 into contractual clauses and platform controls. No company registration number, TIN, licence, certification or data controller/processor registration has been invented or claimed as verified.

## Acceptance system
- Institution registration requires explicit acceptance of Terms, Privacy, School Service Agreement and DPA.
- Staff onboarding requires explicit acceptance of Terms and Privacy.
- Legal acceptance records are stored in `legal_acceptances` with user, tenant, document id, version, server UTC timestamp, method and consent reference.
- Document versions are stored in `legal_document_versions`; material updates create a new version and require renewal through the in-app legal gate.
- Guardian consent for learner data uses an institution-controlled workflow stored in `guardian_consents` (see `/consent/:token`).
