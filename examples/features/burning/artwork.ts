/**
 * Original procedural textures for `examples/features/burning` (zero external images or fonts).
 */
import * as THREE from 'three/webgpu';
import type { BurnPresetId } from '../../../src/experimental/burning';

export function makeBurnArtwork(preset: BurnPresetId): THREE.CanvasTexture {
  const w = 512;
  const h = 640;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (preset === 'paper') {
    // Warm cream archival sheet with crisp geometric modernist study drawn by canvas paths.
    ctx.fillStyle = '#efe6d5';
    ctx.fillRect(0, 0, w, h);
    // Subtle paper fiber speckles
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(120,98,68,0.06)' : 'rgba(255,252,244,0.08)';
      ctx.fillRect((i * 197) % w, (i * 313) % h, 2, 1);
    }
    ctx.fillStyle = '#202b38';
    ctx.fillRect(46, 52, w - 92, h - 180);
    // Sun & mountains illustration (100% original geometry)
    const skyGrad = ctx.createLinearGradient(0, 52, 0, 420);
    skyGrad.addColorStop(0, '#365878');
    skyGrad.addColorStop(0.65, '#c77f54');
    skyGrad.addColorStop(1, '#ecc38a');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(58, 64, w - 116, h - 204);
    ctx.fillStyle = '#fff0cb';
    ctx.beginPath();
    ctx.arc(w * 0.56, 220, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#33404f';
    ctx.beginPath();
    ctx.moveTo(58, 420);
    ctx.lineTo(180, 260);
    ctx.lineTo(310, 355);
    ctx.lineTo(410, 285);
    ctx.lineTo(w - 58, 420);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#18222d';
    ctx.beginPath();
    ctx.moveTo(58, 470);
    ctx.lineTo(140, 360);
    ctx.lineTo(275, 420);
    ctx.lineTo(w - 58, 340);
    ctx.lineTo(w - 58, 500);
    ctx.lineTo(58, 500);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2a2621';
    ctx.fillRect(58, 535, 190, 6);
    ctx.fillStyle = '#6f6557';
    ctx.fillRect(58, 553, 300, 3);
    ctx.fillRect(58, 566, 230, 3);
  } else if (preset === 'cloth') {
    // Deep indigo & ochre woven linen banner.
    ctx.fillStyle = '#273a56';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    for (let x = 0; x < w; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    // Crossed ochre stripe & diamond crest
    ctx.fillStyle = '#d49a45';
    ctx.fillRect(0, h * 0.42, w, 46);
    ctx.fillStyle = '#a8362a';
    ctx.fillRect(0, h * 0.45, w, 18);
    ctx.fillStyle = '#ebe2cf';
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.24);
    ctx.lineTo(w * 0.72, h * 0.46);
    ctx.lineTo(w / 2, h * 0.68);
    ctx.lineTo(w * 0.28, h * 0.46);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#273a56';
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.46, 52, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Autumn dry oak/maple leaf sheet with veins and crisp dark-edge margins.
    const grad = ctx.createRadialGradient(w * 0.48, h * 0.45, 20, w * 0.5, h * 0.5, 340);
    grad.addColorStop(0, '#c87d2e');
    grad.addColorStop(0.55, '#9d4c1c');
    grad.addColorStop(1, '#582913');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(240, 198, 120, 0.45)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.96);
    ctx.lineTo(w / 2, h * 0.1);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const y = h * (0.2 + i * 0.12);
      ctx.beginPath();
      ctx.moveTo(w / 2, y + 40);
      ctx.quadraticCurveTo(w * 0.28, y, w * 0.08, y - 30);
      ctx.moveTo(w / 2, y + 40);
      ctx.quadraticCurveTo(w * 0.72, y, w * 0.92, y - 30);
      ctx.stroke();
    }
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(35,16,8,0.18)' : 'rgba(220,170,90,0.08)';
      ctx.beginPath();
      ctx.arc((i * 173) % w, (i * 251) % h, 1.5 + (i % 4), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
