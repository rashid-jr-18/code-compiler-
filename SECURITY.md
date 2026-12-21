# Security Policy

## Protected Branch Policy (`master`)

All changes targeting `master` should go through pull requests and pass automated CI checks:

- **Build & Security Guardrails (`build-and-verify`):** Verifies the Next.js production build succeeds, ensures `.env` secrets are not committed, and ensures deprecated execution routes (such as `/api/submission`) remain absent.
- **Dependency Security Audit (`dependency-audit`):** Audits production npm packages (`npm audit --omit=dev --audit-level=critical`).
- **History Protection:** Force pushes and branch deletions on `master` are disabled.

## Reporting a Vulnerability

If you discover a security vulnerability in this application (authentication, LTI 1.3 verification, sandbox isolation, or proctoring storage), please do not open a public issue. Report it privately to the repository maintainer (`@rashid-jr-18`) with reproduction steps and affected endpoints.
