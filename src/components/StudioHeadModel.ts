import * as THREE from 'three';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Generates a subtle matte studio acoustic-resin micro-grain texture (albedo + bump)
 * inspired by real reference binaural heads (Neumann KU 100 / KEMAR).
 */
function createAcousticResinTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (cCtx && bCtx) {
    const cImg = cCtx.createImageData(size, size);
    const bImg = bCtx.createImageData(size, size);
    // Deterministic fine sandblasted studio mineral grain
    let seed = 13379;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < size * size; i++) {
      const n = nextRand();
      const idx = i * 4;
      const base = 76 + Math.round((n - 0.5) * 9);
      cImg.data[idx] = base;
      cImg.data[idx + 1] = base + 3;
      cImg.data[idx + 2] = base + 9;
      cImg.data[idx + 3] = 255;

      const bVal = 128 + Math.round((n - 0.5) * 44);
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
    cCtx.putImageData(cImg, 0, 0);
    bCtx.putImageData(bImg, 0, 0);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 4);
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { map, bumpMap };
}

/**
 * Generates a fine pebbled studio leatherette + twin saddle-stitch texture for the headband.
 */
function createLeatherHeadbandTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  if (cCtx && bCtx) {
    cCtx.fillStyle = '#1b1d24';
    cCtx.fillRect(0, 0, w, h);
    bCtx.fillStyle = '#7e7e7e';
    bCtx.fillRect(0, 0, w, h);

    // Subtle leather pebble grain
    let seed = 42421;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 3600; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 1.1 + rand() * 1.9;
      const shade = 22 + Math.round(rand() * 16);
      cCtx.fillStyle = `rgba(${shade}, ${shade + 2}, ${shade + 5}, 0.45)`;
      cCtx.beginPath();
      cCtx.arc(x, y, r, 0, Math.PI * 2);
      cCtx.fill();

      const bShade = 108 + Math.round(rand() * 42);
      bCtx.fillStyle = `rgba(${bShade}, ${bShade}, ${bShade}, 0.5)`;
      bCtx.beginPath();
      bCtx.arc(x, y, r, 0, Math.PI * 2);
      bCtx.fill();
    }

    // Precision twin dark-graphite saddle stitching lines near headband edges
    for (const sy of [34, h - 34]) {
      cCtx.strokeStyle = 'rgba(130, 138, 156, 0.34)';
      cCtx.lineWidth = 2;
      cCtx.setLineDash([7, 6]);
      cCtx.beginPath();
      cCtx.moveTo(0, sy);
      cCtx.lineTo(w, sy);
      cCtx.stroke();

      bCtx.strokeStyle = 'rgba(220, 220, 220, 0.72)';
      bCtx.lineWidth = 2.4;
      bCtx.setLineDash([7, 6]);
      bCtx.beginPath();
      bCtx.moveTo(0, sy);
      bCtx.lineTo(w, sy);
      bCtx.stroke();
    }
    cCtx.setLineDash([]);
    bCtx.setLineDash([]);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);
  map.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 1);
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { map, bumpMap };
}

/**
 * Generates a precision CNC open-back hexagonal acoustic mesh grille texture
 * inspired by flagship mastering headphones (Sennheiser HD 800S / Focal Clear Pro).
 */
function createOpenBackGrilleTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (cCtx && bCtx) {
    // Brushed gunmetal mesh frame background
    const bgGrad = cCtx.createRadialGradient(size / 2, size / 2, 18, size / 2, size / 2, size / 2);
    bgGrad.addColorStop(0, '#3a404f');
    bgGrad.addColorStop(0.55, '#2b303c');
    bgGrad.addColorStop(1, '#1a1d26');
    cCtx.fillStyle = bgGrad;
    cCtx.fillRect(0, 0, size, size);

    bCtx.fillStyle = '#dcdcdc';
    bCtx.fillRect(0, 0, size, size);

    // Subtle acoustic inner driver spider ribs visible behind the grille
    const cx = size / 2;
    const cy = size / 2;
    cCtx.strokeStyle = 'rgba(12, 14, 20, 0.58)';
    cCtx.lineWidth = 10;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      cCtx.beginPath();
      cCtx.moveTo(cx, cy);
      cCtx.lineTo(cx + Math.cos(a) * size * 0.48, cy + Math.sin(a) * size * 0.48);
      cCtx.stroke();
    }

    // Concentric acoustic damper ring behind mesh
    cCtx.strokeStyle = 'rgba(95, 104, 126, 0.35)';
    cCtx.lineWidth = 6;
    cCtx.beginPath();
    cCtx.arc(cx, cy, size * 0.25, 0, Math.PI * 2);
    cCtx.stroke();

    // Precision hexagonal micro-perforation array
    const hexR = 9.2;
    const dx = hexR * 1.92;
    const dy = hexR * 1.66;
    for (let row = -2; row < size / dy + 2; row++) {
      for (let col = -2; col < size / dx + 2; col++) {
        const px = col * dx + (row % 2 === 0 ? 0 : dx * 0.5);
        const py = row * dy;
        const dist = Math.hypot(px - cx, py - cy);
        if (dist > size * 0.48) continue;

        const drawHex = (ctx: CanvasRenderingContext2D, r: number) => {
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ang = (k * Math.PI) / 3 + Math.PI / 6;
            const hx = px + Math.cos(ang) * r;
            const hy = py + Math.sin(ang) * r;
            if (k === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
        };

        // Deep acoustic chamber perforation
        drawHex(cCtx, hexR * 0.72);
        cCtx.fillStyle = '#090a0f';
        cCtx.fill();

        // Subtle metallic rim catchlight on perforation edge
        drawHex(cCtx, hexR * 0.74);
        cCtx.strokeStyle = 'rgba(190, 200, 220, 0.14)';
        cCtx.lineWidth = 1;
        cCtx.stroke();

        // Bump cavity
        drawHex(bCtx, hexR * 0.72);
        bCtx.fillStyle = '#181818';
        bCtx.fill();
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { map, bumpMap };
}

/**
 * Sweeps a chamfered rounded-rectangular cross-section along a 3D curve (CatmullRomCurve3)
 * so headphone arches and steel adjustment sliders have genuine flat industrial geometry
 * instead of generic round tubes.
 */
function createSweptBandGeometry(
  curve: THREE.CatmullRomCurve3,
  widthZ: number,
  thicknessR: number,
  lengthSegments: number,
  crossSegments = 16,
  taperEnds = 0.0,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(lengthSegments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Superellipse cross-section for smooth rounded-rectangular industrial edge bevels
  const profile: Array<{ u: number; v: number }> = [];
  for (let j = 0; j <= crossSegments; j++) {
    const theta = (j / crossSegments) * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    // Superellipse exponent 0.55 yields flat faces with smooth chamfered corners
    const su = Math.sign(ct) * Math.pow(Math.abs(ct), 0.58);
    const sv = Math.sign(st) * Math.pow(Math.abs(st), 0.58);
    profile.push({ u: su, v: sv });
  }

  const pt = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const worldZ = new THREE.Vector3(0, 0, 1);

  for (let i = 0; i <= lengthSegments; i++) {
    const t = i / lengthSegments;
    curve.getPointAt(t, pt);
    const tangent = frames.tangents[i];

    // Keep width axis aligned cleanly along front-to-back (Z) so headband never twists
    binormal.copy(worldZ);
    normal.crossVectors(binormal, tangent).normalize();
    binormal.crossVectors(tangent, normal).normalize();

    const endFactor = 1 - taperEnds * Math.pow(Math.abs(t * 2 - 1), 2.2);
    const halfW = (widthZ * 0.5) * endFactor;
    const halfT = (thicknessR * 0.5) * (1 - taperEnds * 0.4 * Math.pow(Math.abs(t * 2 - 1), 2));

    for (let j = 0; j <= crossSegments; j++) {
      const p = profile[j];
      const vx = pt.x + normal.x * (p.v * halfT) + binormal.x * (p.u * halfW);
      const vy = pt.y + normal.y * (p.v * halfT) + binormal.y * (p.u * halfW);
      const vz = pt.z + normal.z * (p.v * halfT) + binormal.z * (p.u * halfW);
      positions.push(vx, vy, vz);
      uvs.push(t, j / crossSegments);
    }
  }

  const ringStride = crossSegments + 1;
  for (let i = 0; i < lengthSegments; i++) {
    for (let j = 0; j < crossSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomically sculpted studio reference mannequin head geometry
 * (Neumann KU 100 / architectural studio bust proportions) with defined cranium,
 * forehead slope, brow arch, subtle eye sockets, sculpted nose bridge & tip,
 * cheekbones, sculpted upper/lower lips, chin, crisp mandible jaw, and occipital undercut.
 * Convention: -Z = Front (Face), +Z = Back (Occiput), +Y = Crown, -X = Left, +X = Right.
 */
function createAnatomicalHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.312, 88, 64);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    const x = dir.x;
    const y = dir.y;
    const z = dir.z;

    // Balanced classical anthropometric head proportions
    let sx = v.x * 0.8;
    let sy = v.y * 1.14;
    let sz = v.z * 0.99;

    // Sleek, natural upper-rear parietal & occipital curve (no bulbous lower bulge)
    if (z > 0.08 && y > -0.15) {
      const occ = Math.exp(-Math.pow((y - 0.24) * 2.2, 2));
      sz += occ * 0.022 * z;
    }

    // Smooth sub-occipital curve tucking cleanly into the back of the neck
    if (z > 0.1 && y < -0.1) {
      const nuchal = clamp((-y - 0.1) / 0.72, 0, 1);
      sz -= nuchal * 0.082 * clamp(z, 0, 1);
    }

    // Subtle flat temple planes so circumaural earpads seat naturally flush
    const templePlane =
      Math.exp(-Math.pow((Math.abs(x) - 0.88) * 4.5, 2)) *
      Math.exp(-Math.pow((y - 0.04) * 3.1, 2));
    sx *= 1 - templePlane * 0.055;

    // Sculpted mandible jawline, gonial jaw corner & crisp chin profile
    if (y < 0.04) {
      const lower = clamp(-y, 0, 1);
      const jawCorner =
        Math.exp(-Math.pow((Math.abs(x) - 0.66) * 4.6, 2)) *
        Math.exp(-Math.pow((y + 0.44) * 5.2, 2)) *
        Math.exp(-Math.pow((z + 0.02) * 3.2, 2));
      sx *= 1 - lower * 0.37;
      sx += Math.sign(x) * jawCorner * 0.02;

      if (z < 0.04) {
        // Defined chin prominence
        const chin =
          Math.exp(-Math.pow((y + 0.68) * 5.2, 2)) *
          Math.exp(-Math.pow(x * 3.9, 2)) *
          clamp(-z + 0.1, 0, 1);
        sz -= chin * 0.046;
        sy -= chin * 0.024;

        // Clean horizontal under-jaw tuck into throat
        if (y < -0.74) {
          const underJaw = clamp((-y - 0.74) / 0.24, 0, 1);
          sz += underJaw * 0.055;
        }
      }
    }

    // Refined anatomical facial planes (-Z front hemisphere)
    if (z < -0.2) {
      const frontW = clamp((-z - 0.2) / 0.76, 0, 1);

      // Upright architectural forehead plane (prevents excessive backward slope)
      if (y > 0.18) {
        const foreheadLift =
          Math.exp(-Math.pow((y - 0.44) * 3.1, 2)) * Math.exp(-Math.pow(x * 1.9, 2));
        sz -= foreheadLift * 0.022 * frontW;
      }

      // Clean superciliary brow ridge & crisp nasion indentation between eyes
      const browArch =
        Math.exp(-Math.pow((y - 0.21 + Math.abs(x) * 0.06) * 7.2, 2)) *
        Math.exp(-Math.pow(x * 2.1, 2));
      const nasionDip =
        Math.exp(-Math.pow(x * 7.8, 2)) * Math.exp(-Math.pow((y - 0.115) * 11.5, 2));
      sz -= browArch * 0.022 * frontW;
      sz += nasionDip * 0.02 * frontW;

      // Sculpted orbital cavities (eye sockets) + subtle sculpted closed-eyelid contour
      const eyeL =
        Math.exp(-Math.pow((x + 0.27) * 6.0, 2)) * Math.exp(-Math.pow((y - 0.055) * 7.0, 2));
      const eyeR =
        Math.exp(-Math.pow((x - 0.27) * 6.0, 2)) * Math.exp(-Math.pow((y - 0.055) * 7.0, 2));
      sz += (eyeL + eyeR) * 0.028 * frontW;

      const lidL =
        Math.exp(-Math.pow((x + 0.27) * 9.5, 2)) * Math.exp(-Math.pow((y - 0.06) * 13.0, 2));
      const lidR =
        Math.exp(-Math.pow((x - 0.27) * 9.5, 2)) * Math.exp(-Math.pow((y - 0.06) * 13.0, 2));
      sz -= (lidL + lidR) * 0.009 * frontW;

      // Crisp classical nose: straight narrow dorsum -> refined tip -> sharp subnasale undercut
      const noseProfileY = clamp((0.1 - y) / 0.22, 0, 1); // 0 at nasion, 1 at tip
      const noseBridgeMask =
        Math.exp(-Math.pow(x * 11.5, 2)) *
        Math.exp(-Math.pow((y + 0.03) * 6.4, 2)) *
        frontW;
      const noseTip =
        Math.exp(-Math.pow(x * 11.2, 2)) *
        Math.exp(-Math.pow((y + 0.125) * 12.5, 2)) *
        frontW;
      const alarL =
        Math.exp(-Math.pow((x + 0.1) * 15.5, 2)) *
        Math.exp(-Math.pow((y + 0.145) * 14.5, 2)) *
        frontW;
      const alarR =
        Math.exp(-Math.pow((x - 0.1) * 15.5, 2)) *
        Math.exp(-Math.pow((y + 0.145) * 14.5, 2)) *
        frontW;
      const subNasal =
        Math.exp(-Math.pow(x * 7.5, 2)) *
        Math.exp(-Math.pow((y + 0.215) * 17.0, 2)) *
        frontW;

      sz -= noseBridgeMask * (0.018 + noseProfileY * 0.022) + noseTip * 0.036 + (alarL + alarR) * 0.014;
      sz += subNasal * 0.022;

      // Sculpted zygomatic cheekbones & subtle lower cheek plane
      const cheekL =
        Math.exp(-Math.pow((x + 0.44) * 4.5, 2)) * Math.exp(-Math.pow((y + 0.08) * 5.0, 2));
      const cheekR =
        Math.exp(-Math.pow((x - 0.44) * 4.5, 2)) * Math.exp(-Math.pow((y + 0.08) * 5.0, 2));
      sx += (cheekR - cheekL) * 0.018;
      sz -= (cheekL + cheekR) * 0.016 * frontW;

      const hollowL =
        Math.exp(-Math.pow((x + 0.41) * 5.4, 2)) * Math.exp(-Math.pow((y + 0.32) * 5.4, 2));
      const hollowR =
        Math.exp(-Math.pow((x - 0.41) * 5.4, 2)) * Math.exp(-Math.pow((y + 0.32) * 5.4, 2));
      sz += (hollowL + hollowR) * 0.014 * frontW;

      // Crisp upper lip, parting crease, lower lip & mentolabial fold above chin
      const mouthMask = Math.exp(-Math.pow(x * 5.4, 2)) * frontW;
      const upperLip = Math.exp(-Math.pow((y + 0.315) * 19.0, 2)) * mouthMask;
      const lipPart = Math.exp(-Math.pow((y + 0.365) * 30.0, 2)) * mouthMask;
      const lowerLip = Math.exp(-Math.pow((y + 0.415) * 18.0, 2)) * mouthMask;
      const chinFold =
        Math.exp(-Math.pow((y + 0.515) * 16.0, 2)) * Math.exp(-Math.pow(x * 4.8, 2)) * frontW;

      sz -= upperLip * 0.022 + lowerLip * 0.022;
      sz += lipPart * 0.017 + chinFold * 0.021;
    }

    pos.setXYZ(i, sx, sy, sz);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an anatomical sculpted neck, clavicles & upper shoulder bust so the head
 * transitions organically into a machined studio acoustic stand pedestal.
 */
function createAnatomicalBustGeometry(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.365, 0.024),
    new THREE.Vector2(0.34, 0.048),
    new THREE.Vector2(0.32, 0.088),
    new THREE.Vector2(0.285, 0.14),
    new THREE.Vector2(0.215, 0.2),
    new THREE.Vector2(0.145, 0.255),
    new THREE.Vector2(0.125, 0.32),
    new THREE.Vector2(0.126, 0.415),
    new THREE.Vector2(0.132, 0.47),
    new THREE.Vector2(0.0, 0.47),
  ];
  const geo = new THREE.LatheGeometry(profile, 56);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Broaden shoulders laterally (X) and slim chest depth (Z) for true human proportions
    const shoulderBlend = clamp(1 - (v.y - 0.04) / 0.24, 0, 1);
    let nx = v.x * (1.0 + shoulderBlend * 0.34);
    let nz = v.z * (0.94 - shoulderBlend * 0.22);
    let ny = v.y;

    // Subtle sternocleidomastoid / collarbone slope on front (-Z)
    if (v.z < -0.02 && v.y > 0.11 && v.y < 0.25) {
      const clav =
        Math.exp(-Math.pow((v.y - 0.175) * 20, 2)) *
        Math.exp(-Math.pow((Math.abs(v.x) - 0.15) * 8, 2));
      nz -= clav * 0.014;
    }
    // Slight natural forward tilt of upper neck column to meet skull base cleanly
    const neckT = clamp((v.y - 0.22) / 0.25, 0, 1);
    nz += neckT * 0.025;

    pos.setXYZ(i, nx, ny, nz);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a realistic, industrial-design studio acoustic dummy head + flagship open-back
 * reference over-ear headphones (Neumann KU 100 + Sennheiser HD 800S / Focal Clear Pro).
 * Completely free of neon orbital rings, glowing sci-fi bands, or floating halos.
 */
export function buildStudioListenerRig(
  earHeightY: number,
  maxAnisotropy: number,
): {
  root: THREE.Group;
  headPivot: THREE.Group;
  dispose: () => void;
} {
  const disposablesGeo: THREE.BufferGeometry[] = [];
  const disposablesMat: THREE.Material[] = [];
  const disposablesTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposablesGeo.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposablesMat.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposablesTex.push(t);
    return t;
  };

  // Procedural high-detail surface textures
  const resinTex = createAcousticResinTextures(maxAnisotropy);
  trackTex(resinTex.map);
  trackTex(resinTex.bumpMap);

  const leatherTex = createLeatherHeadbandTextures(maxAnisotropy);
  trackTex(leatherTex.map);
  trackTex(leatherTex.bumpMap);

  const grilleTex = createOpenBackGrilleTextures(maxAnisotropy);
  trackTex(grilleTex.map);
  trackTex(grilleTex.bumpMap);

  const root = new THREE.Group();
  root.name = 'listener-root';

  // =========================================================================
  // PHYSICAL STUDIO HARDWARE MATERIALS (realistic roughness & metalness contrast)
  // =========================================================================

  // Matte architectural acoustic mannequin polymer/resin (Neumann KU-100 graphite clay)
  const headResinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7e8494,
      map: resinTex.map,
      bumpMap: resinTex.bumpMap,
      bumpScale: 0.0022,
      roughness: 0.74,
      metalness: 0.06,
    }),
  );

  // Dark anodized CNC aluminum stand pedestal
  const standBaseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161820,
      roughness: 0.36,
      metalness: 0.82,
    }),
  );

  // Brushed stainless steel sliders & machined accents
  const brushedSteelMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd0d6e4,
      roughness: 0.24,
      metalness: 0.94,
      clearcoat: 0.15,
      clearcoatRoughness: 0.3,
    }),
  );

  // Bead-blasted dark titanium / anodized gunmetal headphone shells & yokes
  const anodizedGunmetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x282d3a,
      roughness: 0.34,
      metalness: 0.84,
    }),
  );

  // Satin champagne-silver machined bevel rings & pivot fasteners
  const satinTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb6becf,
      roughness: 0.28,
      metalness: 0.9,
    }),
  );

  // Stitched matte studio leatherette headband cover
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: leatherTex.map,
      bumpMap: leatherTex.bumpMap,
      bumpScale: 0.004,
      roughness: 0.76,
      metalness: 0.04,
    }),
  );

  // Plush dark micro-velour / perforated memory-foam earpads & headband cushions
  const velourPadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14161d,
      bumpMap: resinTex.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );

  // Deep acoustic fabric inner driver baffle
  const acousticClothMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0a0b0f,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );

  // Open-back CNC hexagonal acoustic mesh grille
  const openBackGrilleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: grilleTex.map,
      bumpMap: grilleTex.bumpMap,
      bumpScale: 0.007,
      roughness: 0.38,
      metalness: 0.78,
    }),
  );

  // Matte braided audio cable & ribbed strain-relief rubber
  const cableRubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x171921,
      roughness: 0.82,
      metalness: 0.08,
    }),
  );

  // Subtle physical anodized hardware L/R channel rings (non-emissive anodized metal)
  const leftChannelBandMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6d5ba8,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );
  const rightChannelBandMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa63a4f,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );

  // =========================================================================
  // 1. SCULPTED NECK/SHOULDERS BUST & MACHINED STUDIO MOUNT PEDESTAL
  // =========================================================================
  const BUST_OFFSET_Y = -0.66;

  // Anatomical neck & shoulders sculpture in matching matte acoustic resin
  const bustMesh = new THREE.Mesh(trackGeo(createAnatomicalBustGeometry()), headResinMat);
  bustMesh.position.y = BUST_OFFSET_Y;
  root.add(bustMesh);

  // Heavy machined CNC pedestal collar plate directly beneath the bust
  const plinthProfile = [
    new THREE.Vector2(0.0, -0.055),
    new THREE.Vector2(0.08, -0.055), // central studio stand mount boss (clean from Inferior view)
    new THREE.Vector2(0.085, -0.038),
    new THREE.Vector2(0.36, -0.038),
    new THREE.Vector2(0.39, -0.02),
    new THREE.Vector2(0.395, 0.008),
    new THREE.Vector2(0.375, 0.026),
    new THREE.Vector2(0.35, 0.026),
    new THREE.Vector2(0.0, 0.026),
  ];
  const plinthMesh = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(plinthProfile, 56)), standBaseMat);
  plinthMesh.scale.set(1.32, 1.0, 0.76);
  plinthMesh.position.y = BUST_OFFSET_Y;
  root.add(plinthMesh);

  // Precision chamfered satin-metal perimeter trim on the pedestal base
  const plinthRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.388, 0.0055, 12, 64)),
    satinTrimMat,
  );
  plinthRim.rotation.x = Math.PI / 2;
  plinthRim.scale.set(1.32, 0.76, 1);
  plinthRim.position.y = BUST_OFFSET_Y + 0.004;
  root.add(plinthRim);

  // Crisp machined forward orientation index notch on the front lip of the base (-Z)
  const indexShape = new THREE.Shape();
  indexShape.moveTo(0, 0.05);
  indexShape.lineTo(-0.026, -0.015);
  indexShape.lineTo(0.026, -0.015);
  indexShape.closePath();
  const indexGeo = trackGeo(
    new THREE.ExtrudeGeometry(indexShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
    }),
  );
  const indexMarker = new THREE.Mesh(indexGeo, satinTrimMat);
  indexMarker.rotation.x = -Math.PI / 2;
  indexMarker.position.set(0, BUST_OFFSET_Y + 0.015, -0.278);
  root.add(indexMarker);

  // =========================================================================
  // 2. ROTATING ANATOMICAL HEAD PIVOT (centered at ear acoustic origin 0,0,0)
  // =========================================================================
  const headPivot = new THREE.Group();
  headPivot.position.set(0, earHeightY, 0);
  headPivot.rotation.order = 'YXZ';
  root.add(headPivot);

  // High-resolution anatomically sculpted mannequin head
  const headMesh = new THREE.Mesh(trackGeo(createAnatomicalHeadGeometry()), headResinMat);
  headPivot.add(headMesh);

  // Subtle anatomical outer ear helices nestled naturally inside the circumaural pads
  const innerPinnaGeo = trackGeo(new THREE.TorusGeometry(0.056, 0.016, 12, 24, Math.PI * 1.45));
  for (const side of [-1, 1] as const) {
    const pinna = new THREE.Mesh(innerPinnaGeo, headResinMat);
    pinna.position.set(side * 0.252, -0.02, 0.012);
    pinna.rotation.y = side * (Math.PI / 2 - 0.16);
    pinna.rotation.z = side === -1 ? -Math.PI * 0.22 : Math.PI * 0.78;
    pinna.scale.set(0.7, 1.24, 0.62);
    headPivot.add(pinna);
  }

  // =========================================================================
  // 3. FLAGSHIP REFERENCE OVER-EAR STUDIO HEADPHONES
  // =========================================================================
  const headphonesGroup = new THREE.Group();
  headphonesGroup.name = 'studio-reference-headphones';
  headPivot.add(headphonesGroup);

  // 3A. Wide Sculpted Padded Leatherette Arch Headband (swept rounded-rectangular profile)
  const bandCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.292, 0.195, 0.014),
    new THREE.Vector3(-0.255, 0.312, 0.014),
    new THREE.Vector3(-0.15, 0.398, 0.014),
    new THREE.Vector3(0.0, 0.422, 0.014),
    new THREE.Vector3(0.15, 0.398, 0.014),
    new THREE.Vector3(0.255, 0.312, 0.014),
    new THREE.Vector3(0.292, 0.195, 0.014),
  ]);
  const outerHeadbandMesh = new THREE.Mesh(
    trackGeo(createSweptBandGeometry(bandCurve, 0.098, 0.024, 48, 18, 0.18)),
    leatherMat,
  );
  headphonesGroup.add(outerHeadbandMesh);

  // Satin gunmetal spine trim along the outer crest of the headband
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.294, 0.202, 0.014),
    new THREE.Vector3(-0.258, 0.321, 0.014),
    new THREE.Vector3(-0.153, 0.408, 0.014),
    new THREE.Vector3(0.0, 0.433, 0.014),
    new THREE.Vector3(0.153, 0.408, 0.014),
    new THREE.Vector3(0.258, 0.321, 0.014),
    new THREE.Vector3(0.294, 0.202, 0.014),
  ]);
  const spineMesh = new THREE.Mesh(
    trackGeo(createSweptBandGeometry(spineCurve, 0.032, 0.007, 44, 12, 0.12)),
    anodizedGunmetalMat,
  );
  headphonesGroup.add(spineMesh);

  // Ergonomic segmented memory-foam comfort pads underneath the headband arch
  const innerPadSegments: Array<[number, number]> = [
    [0.14, 0.36],
    [0.39, 0.61],
    [0.64, 0.86],
  ];
  for (const [t0, t1] of innerPadSegments) {
    const segPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 6; s++) {
      const t = t0 + ((t1 - t0) * s) / 6;
      const p = bandCurve.getPointAt(t);
      // Offset slightly inward toward the cranium
      const radial = new THREE.Vector3(p.x, p.y - 0.04, 0).normalize();
      segPts.push(new THREE.Vector3(p.x - radial.x * 0.017, p.y - radial.y * 0.017, p.z));
    }
    const padCurve = new THREE.CatmullRomCurve3(segPts);
    const padMesh = new THREE.Mesh(
      trackGeo(createSweptBandGeometry(padCurve, 0.082, 0.022, 14, 14, 0.28)),
      velourPadMat,
    );
    headphonesGroup.add(padMesh);
  }

  // Shared geometries for symmetrical Left (-1) & Right (+1) mechanical headphone assemblies
  const clampBlockGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.048, 0.072));
  const hexScrewGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.008, 6));
  const swivelHubGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.034, 24));
  const channelBandGeo = trackGeo(new THREE.TorusGeometry(0.0235, 0.0038, 10, 28));
  const pivotBossGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 20));
  const pivotCapGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.026, 16));

  // Plush oval circumaural memory-foam earpad geometry
  const earpadCushionGeo = trackGeo(new THREE.TorusGeometry(0.118, 0.036, 20, 48));
  const innerBaffleGeo = trackGeo(new THREE.CircleGeometry(0.115, 36));

  // Deep stepped CNC machined earcup housing (LatheGeometry scaled oval)
  const cupShellProfile = [
    new THREE.Vector2(0.128, -0.012),
    new THREE.Vector2(0.152, -0.008),
    new THREE.Vector2(0.155, 0.012),
    new THREE.Vector2(0.148, 0.044),
    new THREE.Vector2(0.136, 0.068),
    new THREE.Vector2(0.124, 0.076),
    new THREE.Vector2(0.108, 0.076),
    new THREE.Vector2(0.104, 0.064),
  ];
  const cupShellGeo = trackGeo(new THREE.LatheGeometry(cupShellProfile, 48));
  const cupBezelGeo = trackGeo(new THREE.TorusGeometry(0.114, 0.0052, 14, 48));
  const cupOuterRimGeo = trackGeo(new THREE.TorusGeometry(0.146, 0.0038, 12, 48));
  const openGrilleGeo = trackGeo(new THREE.CircleGeometry(0.11, 44));
  const centerMedallionGeo = trackGeo(new THREE.CylinderGeometry(0.027, 0.032, 0.012, 32));
  const centerCapRimGeo = trackGeo(new THREE.TorusGeometry(0.029, 0.0022, 10, 32));

  // Detachable studio mini-XLR cable jack & strain relief geometries
  const jackCollarGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.028, 18));
  const jackSleeveGeo = trackGeo(new THREE.CylinderGeometry(0.0105, 0.0085, 0.038, 16));
  const jackRibGeo = trackGeo(new THREE.TorusGeometry(0.0105, 0.0022, 8, 18));

  const buildHeadphoneSide = (side: -1 | 1) => {
    const sideGroup = new THREE.Group();
    sideGroup.name = side === -1 ? 'headphone-left' : 'headphone-right';

    // 3B. Machined Aluminum Headband End-Clamp Block + Twin Hex Fasteners
    const clampBlock = new THREE.Mesh(clampBlockGeo, anodizedGunmetalMat);
    clampBlock.position.set(side * 0.292, 0.186, 0.014);
    clampBlock.rotation.z = side * 0.22;
    sideGroup.add(clampBlock);

    for (const dz of [-0.018, 0.018]) {
      const screw = new THREE.Mesh(hexScrewGeo, brushedSteelMat);
      screw.position.set(side * 0.308, 0.188, 0.014 + dz);
      screw.rotation.z = Math.PI / 2 + side * 0.22;
      sideGroup.add(screw);
    }

    // 3C. Brushed Stainless-Steel Telescoping Slider Blade
    const sliderCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.296, 0.175, 0.014),
      new THREE.Vector3(side * 0.312, 0.125, 0.014),
      new THREE.Vector3(side * 0.326, 0.088, 0.014),
    ]);
    const sliderBlade = new THREE.Mesh(
      trackGeo(createSweptBandGeometry(sliderCurve, 0.03, 0.0085, 16, 10, 0)),
      brushedSteelMat,
    );
    sideGroup.add(sliderBlade);

    // Swivel Yoke Turret Hub + Discrete Anodized L/R Hardware Band
    const swivelHub = new THREE.Mesh(swivelHubGeo, anodizedGunmetalMat);
    swivelHub.position.set(side * 0.328, 0.084, 0.014);
    swivelHub.rotation.z = side * -0.12;
    sideGroup.add(swivelHub);

    const channelRing = new THREE.Mesh(
      channelBandGeo,
      side === -1 ? leftChannelBandMat : rightChannelBandMat,
    );
    channelRing.position.set(side * 0.328, 0.086, 0.014);
    channelRing.rotation.x = Math.PI / 2;
    channelRing.rotation.y = side * -0.12;
    sideGroup.add(channelRing);

    // 3D. Articulated Bifurcated Y-Fork Gimbal Yoke (front & rear arms wrapping to earcup pivots)
    const earCenter = new THREE.Vector3(side * 0.282, -0.025, 0.014);
    for (const dirZ of [-1, 1] as const) {
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.33, 0.08, 0.014 + dirZ * 0.014),
        new THREE.Vector3(side * 0.354, 0.06, 0.014 + dirZ * 0.088),
        new THREE.Vector3(side * 0.356, 0.018, 0.014 + dirZ * 0.126),
        new THREE.Vector3(side * 0.336, -0.025, 0.014 + dirZ * 0.132),
      ]);
      const armMesh = new THREE.Mesh(
        trackGeo(new THREE.TubeGeometry(armCurve, 22, 0.0095, 10, false)),
        anodizedGunmetalMat,
      );
      sideGroup.add(armMesh);

      // Machined Gimbal Pivot Boss & Satin Screw Cap on Earcup Perimeter
      const boss = new THREE.Mesh(pivotBossGeo, anodizedGunmetalMat);
      boss.position.set(side * 0.33, -0.025, 0.014 + dirZ * 0.124);
      boss.rotation.x = Math.PI / 2;
      sideGroup.add(boss);

      const cap = new THREE.Mesh(pivotCapGeo, satinTrimMat);
      cap.position.set(side * 0.33, -0.025, 0.014 + dirZ * 0.129);
      cap.rotation.x = Math.PI / 2;
      sideGroup.add(cap);
    }

    // 3E. Deep Layered Circumaural Oval Earcup Assembly
    const cupGroup = new THREE.Group();
    cupGroup.position.copy(earCenter);
    // Slight ergonomic inward clamp angle matching head jaw taper
    cupGroup.rotation.y = side * (Math.PI / 2 - 0.06);
    cupGroup.rotation.x = 0.05;
    sideGroup.add(cupGroup);

    const OVAL_X = 0.84;
    const OVAL_Y = 1.15;

    // Plush oval memory-foam ear cushion pressed flush against the head
    const earpad = new THREE.Mesh(earpadCushionGeo, velourPadMat);
    earpad.scale.set(OVAL_X, OVAL_Y, 1.05);
    earpad.position.z = -0.008;
    cupGroup.add(earpad);

    // Inner dark acoustic driver cloth baffle
    const innerBaffle = new THREE.Mesh(innerBaffleGeo, acousticClothMat);
    innerBaffle.scale.set(OVAL_X, OVAL_Y, 1);
    innerBaffle.position.z = 0.008;
    cupGroup.add(innerBaffle);

    // Stepped machined dark-gunmetal oval aluminum housing
    const cupShell = new THREE.Mesh(cupShellGeo, anodizedGunmetalMat);
    cupShell.rotation.x = Math.PI / 2;
    cupShell.scale.set(OVAL_X, 1.0, OVAL_Y);
    cupShell.position.z = 0.012;
    cupGroup.add(cupShell);

    // Subtle dark-titanium outer chamfer ring around housing shoulder
    const outerRim = new THREE.Mesh(cupOuterRimGeo, satinTrimMat);
    outerRim.scale.set(OVAL_X, OVAL_Y, 1);
    outerRim.position.z = 0.044;
    cupGroup.add(outerRim);

    // Slim machined satin bezel framing the perforated open-back grille
    const grilleBezel = new THREE.Mesh(cupBezelGeo, satinTrimMat);
    grilleBezel.scale.set(OVAL_X, OVAL_Y, 1);
    grilleBezel.position.z = 0.084;
    cupGroup.add(grilleBezel);

    // Recessed CNC perforated hexagonal open-back acoustic grille
    const openGrille = new THREE.Mesh(openGrilleGeo, openBackGrilleMat);
    openGrille.scale.set(OVAL_X, OVAL_Y, 1);
    openGrille.position.z = 0.078;
    cupGroup.add(openGrille);

    // Center machined dark-gunmetal acoustic damper medallion with hairline chamfer
    const medallion = new THREE.Mesh(centerMedallionGeo, anodizedGunmetalMat);
    medallion.rotation.x = Math.PI / 2;
    medallion.position.z = 0.08;
    cupGroup.add(medallion);

    const medallionRim = new THREE.Mesh(centerCapRimGeo, satinTrimMat);
    medallionRim.position.z = 0.086;
    cupGroup.add(medallionRim);

    // 3F. Detachable Mini-XLR Audio Cable Jack, Ribbed Strain Relief & Anchored Braided Cable
    const jackGroup = new THREE.Group();
    jackGroup.position.set(side * 0.028, -0.152, 0.042);
    jackGroup.rotation.z = side * 0.18;
    jackGroup.rotation.x = 0.12;
    cupGroup.add(jackGroup);

    const jackCollar = new THREE.Mesh(jackCollarGeo, satinTrimMat);
    jackCollar.position.y = -0.012;
    jackGroup.add(jackCollar);

    const jackSleeve = new THREE.Mesh(jackSleeveGeo, cableRubberMat);
    jackSleeve.position.y = -0.042;
    jackGroup.add(jackSleeve);

    for (let r = 0; r < 3; r++) {
      const rib = new THREE.Mesh(jackRibGeo, cableRubberMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = -0.034 - r * 0.008;
      jackGroup.add(rib);
    }

    // Compute exact world/sideGroup exit point at the tip of the strain relief so cable attaches seamlessly
    cupGroup.updateMatrix();
    jackGroup.updateMatrix();
    const cableStart = new THREE.Vector3(0, -0.058, 0)
      .applyMatrix4(jackGroup.matrix)
      .applyMatrix4(cupGroup.matrix);

    const cableCurve = new THREE.CatmullRomCurve3([
      cableStart,
      new THREE.Vector3(cableStart.x * 0.96, cableStart.y - 0.1, cableStart.z - 0.025),
      new THREE.Vector3(side * 0.295, -0.45, -0.07),
      new THREE.Vector3(side * 0.34, BUST_OFFSET_Y + 0.015, -0.06),
    ]);
    const cableStub = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(cableCurve, 24, 0.0068, 8, false)),
      cableRubberMat,
    );
    sideGroup.add(cableStub);

    return sideGroup;
  };

  headphonesGroup.add(buildHeadphoneSide(-1));
  headphonesGroup.add(buildHeadphoneSide(1));

  const dispose = () => {
    for (const g of disposablesGeo) g.dispose();
    for (const m of disposablesMat) m.dispose();
    for (const t of disposablesTex) t.dispose();
  };

  return { root, headPivot, dispose };
}
