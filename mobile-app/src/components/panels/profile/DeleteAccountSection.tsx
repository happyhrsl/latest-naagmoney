// ============================================================================
// DeleteAccountSection.tsx — native port of web player-profile/delete-account.tsx
// (DeleteAccountSection, MOBILE layout — web shows this below lg; the desktop
// compact row is hidden at 390px). "Danger Zone" with a confirm dialog:
//   DELETE /api/player  → soft-delete (anonymize) + server-side session clear
// Success → sign out (web: notify 'Account deleted permanently.' + onLogout).
//
// WEB-EXACT mobile geometry (delete-account.tsx :24, :70-119, 390px):
//   section: rounded-xl border-rose-500/30 bg-rose-950/20 p-5 (r14, pad 20)
//   order: [icon box 40×40 r14 bg-rose-500/15 border-rose-500/30 +
//           AlertTriangle w-5 rose-400 | title text-sm bold rose-300
//           uppercase ls 0.7 + sub text-xs slate-400 mt-0.5] (gap-3 mb-3)
//          → warnbox p-3 rounded-xl bg-rose-950/30 border-rose-500/15
//            text-xs rose-300/80 leading-relaxed mb-4
//          → "Delete Account" btn px-4 py-2.5 r14 text-xs bold rose-400
//            bg-rose-600/20 border-rose-500/30 + Trash2 w-4 (BUTTON LAST)
// Light mode: rose tokens have NO html.light remaps (globals.css) — the
// section keeps rose-950/20 bg except bg-rose-500/15 boxes → #FEF2F2/#FCA5A5.
// ============================================================================

import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { ApiError, apiJson } from '@/lib/api';
import { theme, GhostButton, useStyles, getThemeMode } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { AlertTriangleIcon, Trash2Icon } from '@/lib/icons';

interface DeleteResponse {
  ok: boolean;
  message?: string;
}

export function DeleteAccountSection({ onDeleted }: { onDeleted: () => Promise<void> }) {
  const styles = useStyles(makeStyles);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiJson<DeleteResponse>('/api/player', { method: 'DELETE' });
      setConfirmOpen(false);
      haptic('death');
      await onDeleted();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message || 'Failed to delete account.'
          : 'Network error. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.section}>
      {/* web :71-83 — icon box + title/sub row (gap-3 mb-3) */}
      <View style={styles.headRow}>
        <View style={styles.iconBox}>
          <AlertTriangleIcon size={20} color={theme.rose400} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.dangerTitle}>Danger Zone</Text>
          <Text style={styles.sub}>
            Permanently delete your account and all associated data.
          </Text>
        </View>
      </View>

      {/* web :84-89 — warnbox BEFORE the button (mb-4) */}
      <View style={styles.warnBox}>
        <Text style={styles.warnTitle}>⚠ This action is irreversible.</Text>
        <Text style={styles.warnBody}>
          Deleting your account will permanently remove all your chips, stats, cosmetics, friends,
          match history, and clan memberships. This cannot be undone.
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* web :92-99 — Delete Account button LAST on mobile (px-4 py-2.5 r14
          text-xs bold rose-400 + Trash2 w-4 gap-1.5) */}
      <Pressable
        style={({ pressed }) => [styles.deleteBtn, busy && styles.disabled, pressed && styles.pressed]}
        disabled={busy}
        onPress={() => setConfirmOpen(true)}
        accessibilityLabel="Delete Account"
      >
        <Trash2Icon size={16} color={theme.rose400} />
        <Text style={styles.deleteBtnText}>{busy ? 'Deleting...' : 'Delete Account'}</Text>
      </Pressable>

      {/* Confirm dialog (web AlertDialog port) */}
      <Modal
        visible={confirmOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmOpen(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Delete Account Permanently</Text>
            <Text style={styles.modalBody}>
              This will permanently delete your account, all chips, stats, cosmetics, friends, and
              match history. This action is irreversible and cannot be recovered.
            </Text>
            <View style={styles.modalActions}>
              <GhostButton
                label="Cancel"
                onPress={() => setConfirmOpen(false)}
                style={{ flex: 1 }}
              />
              <Pressable
                style={({ pressed }) => [
                  styles.confirmDeleteBtn,
                  busy && styles.disabled,
                  pressed && styles.pressed,
                ]}
                disabled={busy}
                onPress={() => void handleDelete()}
              >
                <Text style={styles.confirmDeleteText}>
                  {busy ? 'Deleting...' : 'Yes, Delete My Account'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';

  return StyleSheet.create({
  // web :24 — rounded-xl border-rose-500/30 bg-rose-950/20 p-5 (no light
  // remap — rose-950 tints keep their dark values in light mode)
  section: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)',
    backgroundColor: 'rgba(76,5,25,0.2)',
    padding: 20,
  },
  // web :71 — flex items-center gap-3 mb-3
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  // web :72 — w-10 h-10 rounded-xl bg-rose-500/15 border-rose-500/30
  // (light: bg-rose-500/15 → #FEF2F2 border #FCA5A5)
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: light ? '#FEF2F2' : 'rgba(244,63,94,0.15)',
    borderWidth: 1,
    borderColor: light ? '#FCA5A5' : 'rgba(244,63,94,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  // web :76 — text-sm font-bold rose-300 uppercase tracking-wider (14/20)
  dangerTitle: {
    color: theme.rose300,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  // web :79 — text-xs text-slate-400 mt-0.5 (12/16)
  sub: { color: theme.slate400, fontSize: 12, lineHeight: 16, marginTop: 2 },
  // web :84 — p-3 rounded-xl bg-rose-950/30 border-rose-500/15 text-xs
  // rose-300/80 leading-relaxed mb-4
  warnBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.15)',
    backgroundColor: 'rgba(76,5,25,0.3)',
    padding: 12,
    marginBottom: 16,
  },
  // web :85 — strong text-rose-300 block mb-0.5 (12/19.5)
  warnTitle: { color: theme.rose300, fontSize: 12, lineHeight: 19.5, fontWeight: '700', marginBottom: 2 },
  warnBody: { color: 'rgba(253,164,175,0.8)', fontSize: 12, lineHeight: 19.5 },
  error: { color: theme.red400, fontSize: 11 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  // web AlertDialogContent — bg-slate-900 border-rose-500/30 rounded-lg
  modalCard: {
    backgroundColor: theme.slate900,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)',
    padding: 20,
    gap: 12,
    width: '100%',
  },
  modalTitle: { color: theme.rose400, fontWeight: '700', fontSize: 16 }, // web text-rose-400
  modalBody: { color: theme.slate400, fontSize: 13, lineHeight: 19 },
  modalActions: { flexDirection: 'row', gap: 10 },
  // web :95 — px-4 py-2.5 bg-rose-600/20 border-rose-500/30 text-rose-400
  // rounded-xl text-xs font-bold + Trash2 w-4 gap-1.5 (h = 10+16+10+2 = 38)
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)',
    backgroundColor: 'rgba(225,29,72,0.2)',
  },
  deleteBtnText: { color: theme.rose400, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  // web AlertDialogAction — bg-rose-600 text-white rounded-lg
  confirmDeleteBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: '#E11D48', // rose-600
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  confirmDeleteText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  });
}

export default DeleteAccountSection;
