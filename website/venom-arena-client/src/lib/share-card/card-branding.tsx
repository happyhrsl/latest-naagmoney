'use client';

/**
 * Card Branding & Rendering — Canvas API drawing functions for share cards.
 * Extracted from share-card for maintainability.
 */

import { countryFlag } from '../game-config';
import { formatChipsIndian as formatChips } from '../format-chips';

// ── Types (re-exported) ──

export interface ProfileCardData {
  playerName: string;
  userTag: string;
  country: string;
  level: number;
  bankedChips: number;
  clanTag?: string | null;
  lifetimeKills: number;
  lifetimeExtracts: number;
  lifetimeDeaths: number;
  biggestExtract: number;
  bestStreak: number;
  totalEarned: number;
  totalLost: number;
}

export interface MilestoneCardData {
  playerName: string;
  userTag: string;
  country: string;
  tierName: string;
  tierBadge: string;
  chipsMilestone: number;
  currentChips: number;
}

// ── Constants ──

const W = 1080;
const H = 1080;

// Load an image from URL (returns a Promise that resolves when the image is loaded)
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// ── Canvas Helpers ──

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawFlag(ctx: CanvasRenderingContext2D, code: string, x: number, y: number, size: number) {
  const flag = countryFlag(code);
  ctx.font = `${size}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(flag, x, y);
}

// ── Background renderer ──

function drawBackground(ctx: CanvasRenderingContext2D) {
  // Dark gradient
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0a0e17');
  grad.addColorStop(0.5, '#0f1623');
  grad.addColorStop(1, '#0a0e17');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.04)';
  ctx.lineWidth = 1;
  for (let i = 0; i < W; i += 60) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, H); ctx.stroke();
  }
  for (let i = 0; i < H; i += 60) {
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(W, i); ctx.stroke();
  }

  // Accent glow circles
  const radGrad = ctx.createRadialGradient(900, 200, 0, 900, 200, 400);
  radGrad.addColorStop(0, 'rgba(220, 38, 38, 0.08)');
  radGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, W, H);

  const radGrad2 = ctx.createRadialGradient(180, 800, 0, 180, 800, 350);
  radGrad2.addColorStop(0, 'rgba(139, 92, 246, 0.06)');
  radGrad2.addColorStop(1, 'transparent');
  ctx.fillStyle = radGrad2;
  ctx.fillRect(0, 0, W, H);
}

async function drawBranding(ctx: CanvasRenderingContext2D, rightBadge: string = 'MATCH HIGHLIGHT') {
  // Top bar
  ctx.fillStyle = 'rgba(220, 38, 38, 0.15)';
  ctx.fillRect(0, 0, W, 80);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.3)';
  ctx.fillRect(0, 78, W, 2);

  // Logo image (actual NaagMoney golden cobra + brand text)
  try {
    const logoImg = await loadImage('/login-logo.jpeg');
    const logoH = 60;
    const logoW = logoImg.naturalWidth * (logoH / logoImg.naturalHeight);
    ctx.drawImage(logoImg, 30, 10, logoW, logoH);
  } catch {
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#ef4444';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('NAAGMONEY', 40, 40);
  }

  // Right side badge
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillStyle = '#f87171';
  ctx.textAlign = 'right';
  ctx.fillText(rightBadge, W - 40, 34);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('Multiplayer Snake Battle', W - 40, 56);

  // Bottom bar
  ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.fillRect(0, H - 60, W, 60);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.15)';
  ctx.fillRect(0, H - 62, W, 2);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'center';
  ctx.fillText('Harvest · Hunt · Playoff', W / 2, H - 28);
}

// ── Profile Card ──

export async function renderProfileCard(data: ProfileCardData): Promise<Blob> {
  const cardW = 1080;
  const cardH = 820;
  const canvas = document.createElement('canvas');
  canvas.width = cardW;
  canvas.height = cardH;
  const ctx = canvas.getContext('2d')!;

  // 1. Background (clipped to card size)
  drawBackground(ctx);

  // 2. Top branding bar (red strip + logo image + right badge)
  ctx.fillStyle = 'rgba(220, 38, 38, 0.15)';
  ctx.fillRect(0, 0, cardW, 70);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.3)';
  ctx.fillRect(0, 68, cardW, 2);

  // Logo image (actual NaagMoney golden cobra + brand text)
  try {
    const logoImg = await loadImage('/login-logo.jpeg');
    const logoH = 52;
    const logoW = logoImg.naturalWidth * (logoH / logoImg.naturalHeight);
    ctx.drawImage(logoImg, 30, 9, logoW, logoH);
  } catch {
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#ef4444';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('NAAGMONEY', 40, 35);
  }

  // Right side badge
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillStyle = '#f87171';
  ctx.textAlign = 'right';
  ctx.fillText('PROFILE CARD', cardW - 40, 28);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('Multiplayer Snake Battle', cardW - 40, 50);

  // 3. Title
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PLAYER PROFILE', cardW / 2, 100);

  // 4. Player info (tightened)
  const py = 130;
  drawFlag(ctx, data.country, cardW / 2, py + 30, 48);

  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.playerName, cardW / 2, py + 85);

  ctx.font = '20px monospace';
  ctx.fillStyle = '#f87171';
  let tagLine = `#${data.userTag}`;
  if (data.clanTag) tagLine += `  [${data.clanTag}]`;
  ctx.fillText(tagLine, cardW / 2, py + 120);

  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillStyle = '#a78bfa';
  ctx.fillText(`CHALLENGER  ·  LVL ${data.level}`, cardW / 2, py + 152);

  // 5. Chips banner (tightened)
  ctx.fillStyle = 'rgba(234, 179, 8, 0.1)';
  roundRect(ctx, 60, py + 180, cardW - 120, 60, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(234, 179, 8, 0.3)';
  ctx.lineWidth = 2;
  roundRect(ctx, 60, py + 180, cardW - 120, 60, 14);
  ctx.stroke();

  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('BANKED CHIPS', cardW / 2, py + 202);
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText(data.bankedChips.toLocaleString('en-IN') + ' c', cardW / 2, py + 228);

  // 6. Stats grid (tightened)
  const stats = [
    { label: 'ELIMINATIONS', value: data.lifetimeKills.toLocaleString(), icon: '💀', color: '#fbbf24' },
    { label: 'EXTRACTIONS', value: data.lifetimeExtracts.toLocaleString(), icon: '✅', color: '#34d399' },
    { label: 'DEATHS', value: data.lifetimeDeaths.toLocaleString(), icon: '☠️', color: '#f87171' },
    { label: 'BEST STREAK', value: String(data.bestStreak), icon: '🔥', color: '#fb923c' },
    { label: 'BIGGEST EXTRACT', value: formatChips(data.biggestExtract), icon: '🏆', color: '#fbbf24' },
    { label: 'TOTAL EARNED', value: formatChips(data.totalEarned), icon: '📈', color: '#34d399' },
  ];

  const gridStart = py + 260;
  const cols = 3;
  const cellW = (cardW - 120) / cols;
  const cellH = 100;

  stats.forEach((s, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = 60 + col * cellW;
    const cy = gridStart + row * (cellH + 10);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    roundRect(ctx, cx, cy, cellW - 10, cellH, 12);
    ctx.fill();

    ctx.font = '22px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.icon, cx + (cellW - 10) / 2, cy + 28);

    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = s.color;
    ctx.fillText(s.value, cx + (cellW - 10) / 2, cy + 58);

    ctx.font = '10px system-ui, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText(s.label, cx + (cellW - 10) / 2, cy + 82);
  });

  // 7. Bottom bar
  ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.fillRect(0, cardH - 45, cardW, 45);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.15)';
  ctx.fillRect(0, cardH - 47, cardW, 2);
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'center';
  ctx.fillText('Harvest · Hunt · Playoff', cardW / 2, cardH - 20);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas toBlob failed'))), 'image/png');
  });
}

// ── Milestone Card ──

export async function renderMilestoneCard(data: MilestoneCardData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  drawBackground(ctx);

  // Big congrats glow
  const radGrad = ctx.createRadialGradient(W / 2, 400, 0, W / 2, 400, 500);
  radGrad.addColorStop(0, 'rgba(234, 179, 8, 0.12)');
  radGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, W, H);

  // Title
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillStyle = '#fbbf24';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🎉 MILESTONE UNLOCKED 🎉', W / 2, 140);

  // Tier badge
  const parts = data.tierBadge.split(' ');
  const badgeEmoji = parts[0] || '🏅';
  const badgeName = parts.slice(1).join(' ');

  ctx.font = '72px serif';
  ctx.fillText(badgeEmoji, W / 2, 280);

  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText(badgeName, W / 2, 360);

  // Chips achieved
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('Total Chips Banked', W / 2, 430);

  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillStyle = '#34d399';
  ctx.fillText(data.chipsMilestone.toLocaleString('en-IN') + ' c', W / 2, 500);

  // Player info
  drawFlag(ctx, data.country, W / 2, 600, 48);

  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.playerName, W / 2, 660);

  ctx.font = '20px monospace';
  ctx.fillStyle = '#f87171';
  ctx.fillText(`#${data.userTag}`, W / 2, 695);

  // CTA
  ctx.fillStyle = 'rgba(220, 38, 38, 0.15)';
  roundRect(ctx, W / 2 - 200, 760, 400, 56, 28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.4)';
  ctx.lineWidth = 2;
  roundRect(ctx, W / 2 - 200, 760, 400, 56, 28);
  ctx.stroke();

  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillStyle = '#f87171';
  ctx.fillText('PLAY NAAGMONEY', W / 2, 788);

  // Branding
  await drawBranding(ctx, 'MILESTONE CARD');

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas toBlob failed'))), 'image/png');
  });
}
