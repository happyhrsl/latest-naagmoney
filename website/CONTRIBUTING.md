# CONTRIBUTING TO NAAGMONEY / VENOM ARENA

Thank you for your interest in contributing to NaagMoney. To maintain our high-concurrency multiplayer stability, sub-40ms tick execution budgets, and commercial production standards, all contributors must strictly adhere to this engineering charter.

---

## 1. CODE OF COLLABORATION & PR WORKFLOW

We maintain a strict **Fork → Topic Branch → Automated Validation → Pull Request → Peer Review** pipeline:

```
[Fork Repository]
       ↓
[Create Feature / Fix Branch: feat/name or fix/issue]
       ↓
[Implement Surgical Code Modifications]
       ↓
[Execute Local Validation Suite: tsc + 500-bot load check]
       ↓
[Open Pull Request with CLA Sign-off]
       ↓
[Dual-Engineer Code Review + CI Gates]
       ↓
[Squash & Merge to main]
```

### Git Branch & Commit Standards
- **Branch Naming:**
  - Features: `feat/short-description` (e.g., `feat/spectator-camera`)
  - Fixes: `fix/issue-description` (e.g., `fix/viewport-cull-edge`)
  - Performance: `perf/optimization-target` (e.g., `perf/spatial-hash-compact`)
  - Security: `sec/hardening-layer` (e.g., `sec/auth-rate-limit`)
- **Semantic Commit Messages:**
  - Use conventional commits format: `<type>(<scope>): <clear imperative description>`
  - Examples:
    - `perf(server): tune spatial visibility hash cell culling`
    - `fix(client): handle sibling shard suffix in arena choice modal`

---

## 2. PRE-PR MANDATORY VALIDATION CHECKLIST

Before opening any Pull Request, every developer MUST locally run and verify our 4 core engineering gates:

### Gate 1: Strict Type Safety (Zero Tolerance)
Both decoupled directory environments must compile with **0 TypeScript errors**:
```bash
# Verify client presentation bundle
cd venom-arena-client
bunx tsc --noEmit

# Verify secure server enclave
cd ../venom-arena-server
bunx tsc --noEmit
```
Any PR containing `@ts-ignore` without explicit architectural justification or emitting compilation warnings will be immediately rejected.

### Gate 2: Sub-40ms Server Tick Budget (The Anti-Lag Directive)
The 20Hz server physics loop runs at a fixed 50ms timestep. Under full 500-entity load (bots + active real players), total per-tick processing time must remain **strictly under 40ms**:
```bash
# Run the high-concurrency load probe in the server directory
cd venom-arena-server
bun scripts/regional-load-test.ts
```
- **Max Tick Processing Time:** $\le 40.0\text{ms}$
- **Fixed Timestep Accumulator:** Must accept 50ms step width without drift.
- **Main Thread Sorting:** **STRICTLY PROHIBITED**. Never perform $O(N \log N)$ distance sorts on global food or entity arrays inside the physics loop. Use `foodVisHash` spatial queries exclusively.

### Gate 3: Mobile Native Profile & Asset Integrity
If client canvas or UI components are modified, verify mobile native synchronization:
```bash
cd venom-arena-client
node scripts/inject-admob-ids.mjs
bash scripts/mobile-preflight.sh
```
Ensure all asset links across Android (`android/app/src/main/res`) and iOS (`ios/App/App/Assets.xcassets`) remain synchronized without broken icon or splash references.

### Gate 4: Binary Wire Protocol Preservation
The WebSocket communication layer utilizes compact binary buffers and predefined opcodes (see `src/game-server/protocol.ts`). 
- Do NOT alter binary opcode layouts, byte offsets, or string table indices without a formal RFC approval.
- All new features must maintain backward compatibility with active mobile game clients.

---

## 3. ARCHITECTURAL BOUNDARIES & RULES

1. **Decoupled Architecture:**
   - `venom-arena-client` is a public presentation bundle. It must never embed backend secrets, database connection strings, or server validation logic.
   - `venom-arena-server` is an isolated secure enclave. It must never import frontend React components, Next.js page routers, or CSS styles.
2. **Food Density Policy:**
   - Ambient map food must never be globally clamped to a barren threshold. Rich food density is preserved across the coordinate plane via spatial visibility streaming.
3. **Smooth Client Glide:**
   - Client canvas rendering runs at 60+ FPS via linear time-delta interpolation. Frame-step creeping and quadratic double-interpolation ($\alpha^2$) are strictly prohibited.

---

## 4. CONTRIBUTOR LICENSE AGREEMENT (CLA)

All contributors must review and sign the [Contributor License Agreement](CLA_TEMPLATE.md) prior to having any code merged into this repository. Submitting a Pull Request constitutes your electronic acceptance of all terms therein, including the 100% IP assignment and 24-month non-compete covenants.
