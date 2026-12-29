import * as THREE from 'three';
import { rng } from '../sim/math.ts';

const canvas = (w: number, h: number, f: (c: CanvasRenderingContext2D) => void, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };

export const teakTexture = () => canvas(512, 512, c => {
  const r = rng(3), n = 8, w = 512 / n; for (let i = 0; i < n; i++) { const l = 52 + r() * 9; c.fillStyle = `hsl(${31 + r() * 5} ${30 + r() * 8}% ${l}%)`; c.fillRect(i * w, 0, w, 512); for (let k = 0; k < 90; k++) { c.fillStyle = `hsla(${26 + r() * 8} 35% ${28 + r() * 45}% / ${0.05 + r() * 0.12})`; c.fillRect(i * w + r() * w, r() * 512, 0.6 + r() * 1.6, 40 + r() * 300); } c.fillStyle = '#1b1815'; c.fillRect(i * w, 0, 4.5, 512); const y = r() * 512; c.fillRect(i * w, y, w, 3); }
});
/** Laizes horizontales, coutures, renforts et bandes de ris. */
export function sailTexture(kind: 'main' | 'jib', accent: string) {
  return canvas(1024, 2048, c => {
    c.fillStyle = '#f3efe4'; c.fillRect(0, 0, 1024, 2048); const r = rng(kind === 'main' ? 4 : 9);
    for (let i = 0; i < 15; i++) { const y = i * 2048 / 15; c.fillStyle = `rgba(${r() < .5 ? '255,255,255' : '190,182,160'},${0.1 + r() * 0.16})`; c.fillRect(0, y, 1024, 2048 / 15); c.strokeStyle = 'rgba(120,112,92,.42)'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, y); c.quadraticCurveTo(512, y + 22, 1024, y - 14); c.stroke(); c.setLineDash([9, 7]); c.lineWidth = 1.5; c.strokeStyle = 'rgba(110,100,80,.55)'; c.beginPath(); c.moveTo(0, y + 9); c.quadraticCurveTo(512, y + 31, 1024, y - 5); c.stroke(); c.setLineDash([]); }
    const patch = (x: number, y: number) => { for (let k = 5; k > 0; k--) { c.fillStyle = 'rgba(205,196,170,.17)'; c.beginPath(); c.arc(x, y, k * 48, 0, 7); c.fill(); c.strokeStyle = 'rgba(120,110,90,.22)'; c.lineWidth = 2; c.stroke(); } }; patch(0, 2048); patch(1024, 2048); patch(0, 0);
    if (kind === 'main') {
      for (const v of [0.2, 0.37]) { const y = 2048 * (1 - v); c.fillStyle = 'rgba(190,180,152,.42)'; c.fillRect(0, y - 14, 1024, 28); for (let i = 1; i < 9; i++) { c.fillStyle = '#6d6452'; c.beginPath(); c.arc(i * 113, y, 7, 0, 7); c.fill(); } }
      for (const v of [0.24, 0.45, 0.66, 0.84]) { c.save(); c.translate(1024, 2048 * (1 - v)); c.rotate(-0.06); c.fillStyle = 'rgba(160,150,125,.3)'; c.fillRect(-560, -9, 560, 18); c.restore(); }
      c.save(); c.translate(400, 760); c.scale(1.55, 1); c.strokeStyle = accent; c.fillStyle = accent; c.lineWidth = 17; c.beginPath(); c.arc(0, 0, 118, 0, 7); c.stroke(); c.beginPath(); c.moveTo(-14, -78); c.lineTo(-14, 52); c.lineTo(-76, 52); c.quadraticCurveTo(-34, 0, -14, -78); c.fill(); c.beginPath(); c.moveTo(6, -48); c.quadraticCurveTo(60, -6, 70, 52); c.lineTo(6, 52); c.fill(); c.restore();
      c.fillStyle = '#17303d'; c.font = '700 104px "Bricolage Grotesque Variable", sans-serif'; c.textAlign = 'center'; c.fillText('FRA 1347', 440, 1130);
    } else { c.fillStyle = 'rgba(23,48,61,.95)'; c.fillRect(985, 0, 39, 2048); c.fillRect(0, 2012, 1024, 36); }
  });
}
export const flagTexture = () => canvas(192, 128, c => { ['#14306e', '#f4f2ec', '#d4212f'].forEach((k, i) => { c.fillStyle = k; c.fillRect(i * 64, 0, 64, 128); }); });
/** Tresse d'un cordage : fuseaux clairs et deux fils témoins, sans rayures franches. */
export const ropeTexture = (a: string, b: string) => canvas(128, 128, c => { c.fillStyle = a; c.fillRect(0, 0, 128, 128); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const t = (x + y) % 8 === 1 || (x - y + 8) % 8 === 5; c.save(); c.translate(x * 16 + 8, y * 16 + 8); c.rotate(y % 2 ? 0.7 : -0.7); c.fillStyle = 'rgba(70,64,52,.42)'; c.fillRect(-10, -7, 20, 14); c.fillStyle = t ? b : a; c.beginPath(); c.ellipse(0, 0, 9.5, 5.6, 0, 0, 7); c.fill(); c.restore(); } });

/** Nom et port d'attache au tableau, marque et immatriculation à l'étrave. */
export const sternTexture = () => canvas(2048, 256, c => { c.clearRect(0, 0, 2048, 256); c.textAlign = 'center'; c.fillStyle = '#f1e7d2'; c.font = '800 98px "Bricolage Grotesque Variable", sans-serif'; c.fillText('Grand Largue', 420, 160); c.font = '700 74px "Bricolage Grotesque Variable", sans-serif'; c.letterSpacing = '12px'; c.fillText('MARSEILLE', 1600, 158); });
export const bowTexture = (accent: string, light: string) => canvas(1024, 256, c => { c.clearRect(0, 0, 1024, 256); c.fillStyle = light; c.textAlign = 'left'; c.font = '700 104px "Bricolage Grotesque Variable", sans-serif'; c.fillText('MA 713 47', 270, 162); c.strokeStyle = c.fillStyle = accent; c.lineWidth = 13; c.beginPath(); c.arc(140, 128, 84, 0, 7); c.stroke(); c.beginPath(); c.moveTo(130, 68); c.lineTo(130, 166); c.lineTo(84, 166); c.quadraticCurveTo(114, 124, 130, 68); c.fill(); c.beginPath(); c.moveTo(146, 90); c.quadraticCurveTo(184, 122, 192, 166); c.lineTo(146, 166); c.fill(); });
