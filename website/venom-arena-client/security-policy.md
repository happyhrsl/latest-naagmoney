# VULNERABILITY DISCLOSURE & SECURITY POLICY

At NaagMoney / Venom Arena, the security and integrity of our financial ledger, player authentication systems, and real-time multiplayer network are paramount. We appreciate the responsible efforts of security researchers in identifying potential vulnerabilities.

---

## 1. REPORTING A VULNERABILITY

Please **DO NOT** create public GitHub issues, discussions, or pull requests for suspected security vulnerabilities.

To report a vulnerability privately, use our designated secure intake channel:
- **Email:** `security@naagmoney.com`
- **PGP Encryption:** Please encrypt sensitive disclosures with our security team PGP public key (Key ID: `0x7B9A44F1`).
- **Required Report Information:**
  - Description of the vulnerability and its potential impact.
  - Step-by-step reproduction instructions or a minimal Proof of Concept (PoC).
  - Target system components affected (e.g., Next.js REST API, Bun Game Server WebSocket, Stripe webhook verification, or PostgreSQL database queries).
  - Your contact information and preferred attribution name.

---

## 2. IN-SCOPE & OUT-OF-SCOPE TARGETS

### In-Scope Vulnerabilities
- Authentication bypass and JWT token forgery.
- Financial ledger manipulation, chip credit duplication, or unauthorized withdrawal triggers.
- Server-side injection (SQL, Command Injection, SSRF).
- Binary WebSocket packet forgery or remote code execution in the Bun Game Server.
- Cross-Site Scripting (XSS) and Cross-Site Request Forgery (CSRF) on authenticated administrative or player sessions.
- Insecure direct object references (IDOR) exposing player profile or financial transaction data.

### Out-of-Scope Activities
- Distributed Denial of Service (DDoS) attacks against game server endpoints or CDN edges.
- Social engineering, phishing, or physical attacks against operators or developers.
- Reports from automated vulnerability scanners without a validated, actionable PoC.
- Attacks requiring physical access to a user's unlocked device.

---

## 3. RESPONSE & REMEDIATION COMMITMENTS

We adhere to the following Service Level Agreements (SLAs) for vulnerability reports:

| Phase | Target Timeline | Action |
|---|---|---|
| **Initial Acknowledgment** | **< 24 Hours** | Confirmation of receipt and assignment of a lead security engineer. |
| **Triage & Validation** | **< 72 Hours** | Reproduction of the finding, severity scoring (CVSS v3.1), and impact analysis. |
| **Hotfix & Deployment** | **< 7 Days** | Development, testing, and production deployment of an isolated security patch. |
| **Coordinated Disclosure** | **30 Days Post-Fix** | Mutual public disclosure or release notes, respecting researcher attribution. |

---

## 4. SAFE HARBOR POLICY

If you conduct vulnerability research in good faith and in compliance with this policy:
1. We will not pursue legal action or initiate law enforcement complaints against you;
2. We will treat your research as authorized conduct under applicable computer crime statutes;
3. We will collaborate transparently to understand and resolve the vulnerability promptly.

We ask that you allow reasonable time for remediation prior to disclosing any technical details publicly, and that you avoid destroying data, degrading production player latency, or accessing unauthorized player records.
