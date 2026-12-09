#!/usr/bin/env bash
set -e

echo "=== Patch 1: clans/deposit/route.ts — add TransactionLedger.create ==="
# Insert the TransactionLedger.create call right before "// Check level up" in deposit route
# Using a Python-based in-place edit for reliability with multi-line inserts
python3 - << 'PY'
import re

# --- clans/deposit/route.ts ---
f = 'src/app/api/clans/deposit/route.ts'
src = open(f).read()
# Insert ledger create after the activity log, before treasury challenge progress
needle = "      // Update treasury challenge progress for current week"
insert = """      // Write to TransactionLedger so the deposit appears in the player's
      // unified transaction history (matches + rewards + clan treasury moves).
      // amount is NEGATIVE because chips are leaving the player's wallet.
      const playerAfterDeposit = await tx.player.findUnique({ where: { id: me.id }, select: { bankedChips: true } });
      await tx.transactionLedger.create({
        data: {
          playerId: me.id,
          type: 'CLAN_DEPOSIT',
          amount: -amount,
          balanceAfter: playerAfterDeposit?.bankedChips ?? 0,
          reason: 'clan_treasury_deposit',
          referenceId: tag,
          metadata: JSON.stringify({ clanTag: tag, amount, treasuryAfter: clan.bankedChips + amount }),
          createdAt: new Date(),
        },
      });

"""
if 'CLAN_DEPOSIT' not in src:
    src = src.replace(needle, insert + needle)
    open(f, 'w').write(src)
    print(f"  patched {f}")
else:
    print(f"  already patched {f} (skipping)")

# --- clans/withdraw/route.ts ---
f = 'src/app/api/clans/withdraw/route.ts'
src = open(f).read()
needle = "      const updatedClan = await tx.clan.findUnique({ where: { tag }, select: { bankedChips: true } });"
insert = """      // Write to TransactionLedger so the withdrawal appears in the player's
      // unified transaction history. amount is POSITIVE (chips returning to wallet).
      const playerAfterWithdraw = await tx.player.findUnique({ where: { id: me.id }, select: { bankedChips: true } });
      await tx.transactionLedger.create({
        data: {
          playerId: me.id,
          type: 'CLAN_WITHDRAW',
          amount: amount,
          balanceAfter: playerAfterWithdraw?.bankedChips ?? 0,
          reason: 'clan_treasury_withdraw',
          referenceId: tag,
          metadata: JSON.stringify({ clanTag: tag, amount, treasuryAfter: clan.bankedChips - amount }),
          createdAt: new Date(),
        },
      });

"""
if 'CLAN_WITHDRAW' not in src:
    src = src.replace(needle, insert + needle)
    open(f, 'w').write(src)
    print(f"  patched {f}")
else:
    print(f"  already patched {f} (skipping)")

# --- clans/payout/route.ts ---
# Note: payout credits the TARGET player, not the actor. So we write the ledger
# entry for the target player (they're the one receiving chips).
f = 'src/app/api/clans/payout/route.ts'
src = open(f).read()
needle = "      const updatedClan = await tx.clan.findUnique({ where: { tag }, select: { bankedChips: true } });"
insert = """      // Write to TransactionLedger for the TARGET player (they receive the chips).
      // amount is POSITIVE (chips entering target's wallet).
      const targetAfterPayout = await tx.player.findUnique({ where: { id: target.id }, select: { bankedChips: true } });
      await tx.transactionLedger.create({
        data: {
          playerId: target.id,
          type: 'CLAN_PAYOUT',
          amount: amount,
          balanceAfter: targetAfterPayout?.bankedChips ?? 0,
          reason: 'clan_treasury_payout',
          referenceId: tag,
          metadata: JSON.stringify({ clanTag: tag, amount, distributedBy: me.userTag, targetTag: target.userTag }),
          createdAt: new Date(),
        },
      });

"""
if 'CLAN_PAYOUT' not in src:
    src = src.replace(needle, insert + needle)
    open(f, 'w').write(src)
    print(f"  patched {f}")
else:
    print(f"  already patched {f} (skipping)")

# --- match-history/route.ts — add labels for the 3 new types ---
f = 'src/app/api/player/match-history/route.ts'
src = open(f).read()
needle = "    'COSMETIC_PURCHASE': '🎨 Cosmetic Purchase',"
insert = "    'COSMETIC_PURCHASE': '🎨 Cosmetic Purchase',\n    'CLAN_DEPOSIT': '🏛️ Clan Treasury Deposit',\n    'CLAN_WITHDRAW': '🏦 Clan Treasury Withdrawal',\n    'CLAN_PAYOUT': '🎁 Clan Payout Received',"
if 'CLAN_DEPOSIT' not in src:
    src = src.replace(needle, insert)
    open(f, 'w').write(src)
    print(f"  patched {f}")
else:
    print(f"  already patched {f} (skipping)")

# --- player-profile.tsx — rename "Match History Ledger" → "Transaction History Ledger" ---
f = 'src/components/panels/player-profile.tsx'
src = open(f).read()
old_label = "{ id: 'history', label: 'Match History Ledger', icon: History },"
new_label = "{ id: 'history', label: 'Transaction History Ledger', icon: History },"
if old_label in src:
    src = src.replace(old_label, new_label)
    open(f, 'w').write(src)
    print(f"  patched {f}")
else:
    print(f"  already patched {f} (skipping)")

print("=== All patches applied ===")
PY
