/**
 * Procedural high-resolution CanvasTextures for the 2020s hero sedan interior & exterior:
 *   - Contrast-stitched dark charcoal leather (normal-like shading & visible diamond/seam stitching)
 *   - Honeycomb grille mesh
 *   - Live 1024×384 digital instrument cluster (speed/RPM dials, needles, gear, fuel/temp, beam icons)
 *   - 1024×512 floating center infotainment screen (night nav map of I-44 W, climate, audio)
 */
import * as THREE from 'three/webgpu';

export function makeStitchedLeatherTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#1b1e25';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle leather grain speckle
  for (let i = 0; i < 14000; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233 + 1.7) * 24634.6345) % 1;
    const bright = (i % 3 === 0) ? 255 : 0;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},0.032)`;
    ctx.fillRect(Math.abs(x) * 512, Math.abs(y) * 512, 2, 2);
  }

  // Ribbed bolsters + diamond quilt center seams
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 4;
  for (let x = -512; x < 1024; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 512, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 512, 0); ctx.lineTo(x, 512); ctx.stroke();
  }
  // Crisp silver-slate contrast double stitching along quilted seams
  ctx.strokeStyle = 'rgba(182, 198, 224, 0.58)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 5]);
  for (let x = -512; x < 1024; x += 64) {
    ctx.beginPath(); ctx.moveTo(x + 2, 0); ctx.lineTo(x + 514, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 510, 0); ctx.lineTo(x - 2, 512); ctx.stroke();
  }
  ctx.setLineDash([]);

  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function makeGrilleTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#333a47';
  ctx.lineWidth = 2.5;
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 256; x += 24) {
      const ox = (y / 16) % 2 === 0 ? 0 : 12;
      ctx.beginPath();
      ctx.moveTo(x + ox + 4, y);
      ctx.lineTo(x + ox + 16, y);
      ctx.lineTo(x + ox + 20, y + 8);
      ctx.lineTo(x + ox + 16, y + 16);
      ctx.lineTo(x + ox + 4, y + 16);
      ctx.lineTo(x + ox, y + 8);
      ctx.closePath();
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1.5);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface ClusterDrawer {
  readonly texture: THREE.CanvasTexture;
  update(mph: number, rpm: number, highBeam: boolean, leftTurn: boolean, rightTurn: boolean, milepost: string): void;
}

export function makeClusterDrawer(): ClusterDrawer {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 360;
  const ctx = cv.getContext('2d')!;
  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const drawGauge = (cx: number, cy: number, r: number, val: number, maxVal: number, ticks: number, stepLbl: number, unit: string, accent: string, bigText: string) => {
    // Dark recessed dial ring
    const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.15);
    grad.addColorStop(0, '#0a1222');
    grad.addColorStop(0.85, '#040812');
    grad.addColorStop(1, '#10203a');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, r + 10, 0, Math.PI * 2); ctx.fill();

    const a0 = Math.PI * 0.78;
    const span = Math.PI * 1.44;
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + span); ctx.stroke();

    const frac = Math.max(0, Math.min(1, val / maxVal));
    ctx.strokeStyle = accent;
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + span * frac); ctx.stroke();

    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= ticks; i++) {
      const a = a0 + (span * i) / ticks;
      const major = i % 2 === 0;
      const co = Math.cos(a), si = Math.sin(a);
      ctx.strokeStyle = i >= ticks - 2 && maxVal === 8 ? '#ef4444' : major ? '#f1f5f9' : '#64748b';
      ctx.lineWidth = major ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + co * (r - (major ? 22 : 13)), cy + si * (r - (major ? 22 : 13)));
      ctx.lineTo(cx + co * (r - 2), cy + si * (r - 2));
      ctx.stroke();
      if (major) {
        ctx.fillStyle = i >= ticks - 2 && maxVal === 8 ? '#f87171' : '#dbeafe';
        ctx.font = '600 20px system-ui, sans-serif';
        ctx.fillText(String(i * stepLbl), cx + co * (r - 40), cy + si * (r - 40));
      }
    }

    // Glowing red-orange physical needle
    const na = a0 + span * frac;
    ctx.save();
    ctx.strokeStyle = '#ff5a36';
    ctx.lineWidth = 5;
    ctx.shadowColor = '#ff5a36';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 16, cy - Math.sin(na) * 16);
    ctx.lineTo(cx + Math.cos(na) * (r - 12), cy + Math.sin(na) * (r - 12));
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 46px system-ui, sans-serif';
    ctx.fillText(bigText, cx, cy + 48);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(unit, cx, cy + 80);
  };

  const update = (mph: number, rpm: number, highBeam: boolean, leftTurn: boolean, rightTurn: boolean, milepost: string) => {
    ctx.fillStyle = '#03060f';
    ctx.fillRect(0, 0, 1024, 360);

    // Subtle top chrome bezel line
    const bg = ctx.createLinearGradient(0, 0, 0, 360);
    bg.addColorStop(0, '#070f20'); bg.addColorStop(1, '#02040a');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 360);

    drawGauge(205, 192, 134, mph, 140, 14, 10, 'MPH', '#38bdf8', String(Math.round(mph)));
    drawGauge(819, 192, 134, rpm / 1000, 8, 16, 0.5, 'x1000 RPM', rpm > 5800 ? '#f43f5e' : '#2dd4bf', (rpm / 1000).toFixed(1));

    // Center driver assistance & road lane graphic
    ctx.strokeStyle = 'rgba(56,189,248,0.45)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(466, 268); ctx.lineTo(492, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(558, 268); ctx.lineTo(532, 128); ctx.stroke();
    // Little car silhouette in lane
    ctx.fillStyle = '#60a5fa';
    ctx.beginPath(); ctx.roundRect(496, 196, 32, 46, 6); ctx.fill();

    // Status header
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e2e8f0'; ctx.font = '700 28px system-ui, sans-serif';
    ctx.fillText('I-44 W', 512, 66);
    ctx.fillStyle = '#93c5fd'; ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(`D7  ·  MP ${milepost}`, 512, 98);

    // Beam indicator icons
    ctx.fillStyle = highBeam ? '#38bdf8' : '#22c55e';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(highBeam ? 'HIGH BEAM' : 'LOW BEAM', 512, 306);

    // Turn arrows
    ctx.font = '700 30px system-ui, sans-serif';
    ctx.fillStyle = leftTurn ? '#4ade80' : '#1e293b'; ctx.fillText('◄', 410, 56);
    ctx.fillStyle = rightTurn ? '#4ade80' : '#1e293b'; ctx.fillText('►', 614, 56);

    // Fuel & coolant bars
    ctx.fillStyle = '#334155'; ctx.fillRect(386, 328, 96, 9); ctx.fillRect(542, 328, 96, 9);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(386, 328, 72, 9);
    ctx.fillStyle = '#22c55e'; ctx.fillRect(542, 328, 52, 9);
    ctx.fillStyle = '#94a3b8'; ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('FUEL 75%', 434, 318);
    ctx.fillText('TEMP 195°', 590, 318);

    // Ambient temp & clock
    ctx.fillStyle = '#cbd5e1'; ctx.font = '500 16px system-ui, sans-serif';
    ctx.fillText('54°F', 392, 134); ctx.fillText('11:42 PM', 630, 134);

    texture.needsUpdate = true;
  };
  update(70, 2150, false, false, false, '246.8');
  return { texture, update };
}

export function makeInfotainmentTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const ctx = cv.getContext('2d')!;

  // Sleek dark-mode UI frame
  ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, 1024, 512);
  // Navigation map panel (left 62%)
  const mg = ctx.createLinearGradient(0, 0, 640, 440);
  mg.addColorStop(0, '#0c1528'); mg.addColorStop(1, '#080e1c');
  ctx.fillStyle = mg; ctx.fillRect(18, 54, 620, 378);
  // Topographic contour hints
  ctx.strokeStyle = 'rgba(100,116,139,0.16)'; ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath(); ctx.ellipse(260 + i * 35, 220 + (i % 2) * 30, 110 + i * 40, 55 + i * 24, -0.35, 0, Math.PI * 2); ctx.stroke();
  }
  // Curved I-44 W route polyline
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(560, 412); ctx.quadraticCurveTo(380, 280, 240, 210); ctx.quadraticCurveTo(160, 165, 86, 86); ctx.stroke();
  ctx.fillStyle = '#0ea5e9';
  ctx.beginPath(); ctx.moveTo(356, 260); ctx.lineTo(382, 294); ctx.lineTo(366, 290); ctx.lineTo(354, 304); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e0f2fe'; ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('NEXT: Exit 242 · MO AH', 44, 102);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 18px system-ui, sans-serif';
  ctx.fillText('St. Clair 6.4 mi  ·  Springfield 159 mi', 44, 134);

  // Right media & vehicle telemetry cards
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.roundRect(658, 54, 348, 180, 16); ctx.fill();
  ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.roundRect(678, 76, 90, 90, 12); ctx.fill();
  ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(723, 121, 22, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f8fafc'; ctx.font = '700 22px system-ui, sans-serif'; ctx.fillText('Night Highway', 784, 108);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 16px system-ui, sans-serif'; ctx.fillText('Ozark Radio · 98.7 FM', 784, 138);
  ctx.fillStyle = '#38bdf8'; ctx.fillRect(678, 198, 220, 5);
  ctx.fillStyle = '#334155'; ctx.fillRect(898, 198, 86, 5);

  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.roundRect(658, 250, 348, 182, 16); ctx.fill();
  ctx.fillStyle = '#93c5fd'; ctx.font = '600 15px system-ui, sans-serif'; ctx.fillText('CORRIDOR STATIONS', 682, 286);
  ctx.fillStyle = '#e2e8f0'; ctx.font = '500 19px system-ui, sans-serif';
  ctx.fillText('• Exit 247 · Union (US 50)', 682, 326);
  ctx.fillText('• Exit 240 · St. Clair (Gas/Motel)', 682, 362);
  ctx.fillText('• End · Glimmerjack’s Travel Ctr', 682, 398);

  // Status & dual-zone climate bar
  ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, 1024, 40);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('11:42 PM   ·   5G   ·   54°F', 24, 26);
  ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 446, 1024, 66);
  ctx.fillStyle = '#f8fafc'; ctx.font = '700 28px system-ui, sans-serif';
  ctx.fillText('70°', 70, 488); ctx.fillText('69°', 900, 488);
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('AUTO   ·   DEFROST   ·   SEATS   ·   AUDIO   ·   CAR', 250, 486);

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
