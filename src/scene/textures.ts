import * as THREE from 'three';

export interface ProceduralTextureSet {
  courtAlbedo: THREE.CanvasTexture;
  courtRoughness: THREE.CanvasTexture;
  ballAlbedo: THREE.CanvasTexture;
  ballBump: THREE.CanvasTexture;
  jerseyAlbedo: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates 100% procedural PBR textures on offscreen canvases (zero external assets / 404s).
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const courtAlbedo = buildCourtAlbedo(maxAnisotropy);
  const courtRoughness = buildCourtRoughness(maxAnisotropy);
  const ballAlbedo = buildBasketballAlbedo(maxAnisotropy);
  const ballBump = buildBasketballBump(maxAnisotropy);
  const jerseyAlbedo = buildJerseyAlbedo(maxAnisotropy);
  const contactShadow = buildContactShadowTexture();

  return {
    courtAlbedo,
    courtRoughness,
    ballAlbedo,
    ballBump,
    jerseyAlbedo,
    contactShadow,
    dispose: () => {
      courtAlbedo.dispose();
      courtRoughness.dispose();
      ballAlbedo.dispose();
      ballBump.dispose();
      jerseyAlbedo.dispose();
      contactShadow.dispose();
    },
  };
}

function buildCourtAlbedo(anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base warm maple hardwood
  ctx.fillStyle = '#B88958';
  ctx.fillRect(0, 0, w, h);

  // Staggered maple planks running along Z (vertical in UV)
  const plankCols = 32;
  const colW = w / plankCols;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let c = 0; c < plankCols; c++) {
    let y = -Math.floor(rand() * 140);
    while (y < h) {
      const plankH = 90 + Math.floor(rand() * 140);
      const tone = rand();
      const r = Math.floor(170 + tone * 34);
      const g = Math.floor(124 + tone * 28);
      const b = Math.floor(76 + tone * 22);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(c * colW + 0.5, y + 0.5, colW - 1, plankH - 1);

      // Subtle wood grain streaks
      ctx.fillStyle = `rgba(72, 42, 18, ${0.04 + rand() * 0.05})`;
      ctx.fillRect(c * colW + 4, y + 4, colW * 0.28, plankH - 8);
      ctx.fillRect(c * colW + colW * 0.58, y + 2, colW * 0.16, plankH - 4);

      // Plank seam hairline
      ctx.strokeStyle = 'rgba(58, 34, 16, 0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(c * colW, y, colW, plankH);
      y += plankH;
    }
  }

  // Paint the NBA key (obsidian charcoal paint lane centered near baseline top)
  // Court plane maps 14m x 14m; hoop baseline is at top of canvas (z = -5.6m)
  const pxPerMeter = w / 14;
  const cx = w / 2;
  const baselineY = h * 0.1;

  // Dark slate apron outside baseline
  ctx.fillStyle = '#141821';
  ctx.fillRect(0, 0, w, baselineY);

  // Painted key / lane (4.88m wide x 5.79m deep)
  const laneW = 4.88 * pxPerMeter;
  const laneH = 5.79 * pxPerMeter;
  ctx.fillStyle = 'rgba(20, 26, 38, 0.88)';
  ctx.fillRect(cx - laneW / 2, baselineY, laneW, laneH);

  // Subtle inner key tint
  ctx.fillStyle = 'rgba(249, 115, 22, 0.12)';
  ctx.fillRect(cx - laneW / 2 + 8, baselineY + 4, laneW - 16, laneH - 8);

  // Crisp court markings in warm white
  ctx.strokeStyle = 'rgba(245, 245, 248, 0.92)';
  ctx.lineWidth = 5;

  // Baseline
  ctx.beginPath();
  ctx.moveTo(0, baselineY);
  ctx.lineTo(w, baselineY);
  ctx.stroke();

  // Lane box
  ctx.strokeRect(cx - laneW / 2, baselineY, laneW, laneH);

  // Inner lane hash lines
  const hashOffsets = [2.13, 3.05, 3.96, 4.88];
  hashOffsets.forEach((m) => {
    const hy = baselineY + m * pxPerMeter;
    ctx.beginPath();
    ctx.moveTo(cx - laneW / 2 - 14, hy);
    ctx.lineTo(cx - laneW / 2, hy);
    ctx.moveTo(cx + laneW / 2, hy);
    ctx.lineTo(cx + laneW / 2 + 14, hy);
    ctx.stroke();
  });

  // Free throw circle (radius 1.83m)
  const ftRadius = 1.83 * pxPerMeter;
  ctx.beginPath();
  ctx.arc(cx, baselineY + laneH, ftRadius, 0, Math.PI);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([14, 14]);
  ctx.beginPath();
  ctx.arc(cx, baselineY + laneH, ftRadius, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Restricted area arc (radius 1.22m centered under hoop 1.22m from baseline)
  const hoopY = baselineY + 1.22 * pxPerMeter;
  ctx.strokeStyle = '#F97316';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, hoopY, 1.22 * pxPerMeter, 0, Math.PI);
  ctx.stroke();

  // 3-point arc (radius 7.24m)
  ctx.strokeStyle = 'rgba(245, 245, 248, 0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, hoopY, 7.24 * pxPerMeter, 0.14 * Math.PI, 0.86 * Math.PI);
  ctx.stroke();

  // Subtle calibration grid ticks in the studio practice zone (for Blender scale reference: 1m)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;
  for (let m = -6; m <= 6; m++) {
    const gx = cx + m * pxPerMeter;
    ctx.beginPath();
    ctx.moveTo(gx, baselineY);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function buildCourtRoughness(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Polished satin court finish (low-mid roughness ~0.26–0.38)
  ctx.fillStyle = 'rgb(76, 76, 76)';
  ctx.fillRect(0, 0, w, h);

  // Plank variation in sheen
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const cols = 32;
  const colW = w / cols;
  for (let c = 0; c < cols; c++) {
    const val = Math.floor(62 + rand() * 34);
    ctx.fillStyle = `rgb(${val},${val},${val})`;
    ctx.fillRect(c * colW, 0, colW - 1, h);
  }

  // Painted lane slightly more matte
  ctx.fillStyle = 'rgb(112, 112, 112)';
  ctx.fillRect(w * 0.325, h * 0.1, w * 0.35, h * 0.41);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildBasketballAlbedo(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich NBA burnt orange leather
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#B94718');
  grad.addColorStop(0.5, '#D4561E');
  grad.addColorStop(1, '#A93D13');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle leather pebble stipple
  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4500; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,180,120,0.08)' : 'rgba(60,18,5,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Authentic black rubber channel seams
  ctx.strokeStyle = '#181414';
  ctx.lineWidth = 5;

  // Equator seam
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  // Meridian seams
  ctx.beginPath();
  ctx.moveTo(w * 0.25, 0);
  ctx.lineTo(w * 0.25, h);
  ctx.moveTo(w * 0.75, 0);
  ctx.lineTo(w * 0.75, h);
  ctx.stroke();

  // Curved side rib channels
  ctx.beginPath();
  for (let x = 0; x <= w; x += 4) {
    const theta = (x / w) * Math.PI * 2;
    const y1 = h * 0.5 + Math.sin(theta * 2) * h * 0.28;
    if (x === 0) ctx.moveTo(x, y1);
    else ctx.lineTo(x, y1);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildBasketballBump(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  let seed = 999;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 3200; i++) {
    const v = Math.floor(110 + rand() * 55);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }

  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.moveTo(w * 0.25, 0);
  ctx.lineTo(w * 0.25, h);
  ctx.moveTo(w * 0.75, 0);
  ctx.lineTo(w * 0.75, h);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildJerseyAlbedo(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deep obsidian-slate pro practice jersey
  ctx.fillStyle = '#161B26';
  ctx.fillRect(0, 0, w, h);

  // Fine athletic mesh weave micro-pattern
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  for (let y = 0; y < h; y += 6) {
    for (let x = (y % 12 === 0 ? 0 : 3); x < w; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Side accent stripes (amber/white athletic piping)
  ctx.fillStyle = '#F97316';
  ctx.fillRect(0, 0, 24, h);
  ctx.fillRect(w - 24, 0, 24, h);
  ctx.fillStyle = '#F4F4F5';
  ctx.fillRect(24, 0, 6, h);
  ctx.fillRect(w - 30, 0, 6, h);

  // Subtle horizontal chest band
  ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
  ctx.fillRect(30, 120, w - 60, 14);

  // Jersey number "24" front & back
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 132px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#F97316';
  ctx.lineWidth = 6;
  ctx.strokeText('24', w * 0.25, h * 0.52);
  ctx.fillText('24', w * 0.25, h * 0.52);
  ctx.strokeText('24', w * 0.75, h * 0.52);
  ctx.fillText('24', w * 0.75, h * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.06,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(5, 7, 12, 0.72)');
  grad.addColorStop(0.55, 'rgba(5, 7, 12, 0.30)');
  grad.addColorStop(1, 'rgba(5, 7, 12, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
