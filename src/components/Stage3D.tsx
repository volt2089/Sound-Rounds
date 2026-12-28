import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AudioChannel,
  CameraViewMode,
  ChannelPosition,
  HeadRotation,
  ReflectionsState,
  WallKey,
  ZoomRangeMeters,
} from '../types/orbita';
import {
  Vec3,
  cartesianToPolar,
  clamp,
  computeEffectivePosition,
  computeStereoPointPositions,
  wrapAzimuthDeg,
} from '../audio/dspMath';
import { WALL_KEYS } from '../audio/acoustics';
import { buildStudioListenerRig } from './StudioHeadModel';

interface Stage3DProps {
  channels: AudioChannel[];
  selectedChannelId: string | null;
  headRotation: HeadRotation;
  reflections: ReflectionsState;
  trajectoryPoints?: Vec3[];
  motionRecording?: boolean;
  onSelectChannel: (id: string) => void;
  onDragChannelPosition: (
    channelId: string,
    nextPos: Partial<ChannelPosition>,
    recordHistory: boolean,
  ) => void;
  viewMode: CameraViewMode;
  onChangeViewMode: (mode: CameraViewMode) => void;
  zoomRange: ZoomRangeMeters;
  onChangeZoomRange: (range: ZoomRangeMeters) => void;
}

const ZOOM_OPTIONS: ZoomRangeMeters[] = [3, 6, 12, 18, 24, 30];
const VIEW_OPTIONS: { id: CameraViewMode; label: string; tip: string }[] = [
  { id: '3d', label: '3D', tip: 'Vista libre 3D con hemisferio superior e inferior. Arrastra el fondo para orbitar alrededor y debajo de la cabeza.' },
  { id: 'top', label: 'Superior', tip: 'Vista cenital desde arriba para ajustar azimut izquierda/derecha y profundidad.' },
  { id: 'side', label: 'Lateral', tip: 'Vista de perfil completo (+Y arriba y -Y abajo) para colocar sonidos frente abajo, atrás abajo o arriba.' },
  { id: 'rear', label: 'Trasera', tip: 'Vista detrás de la cabeza mirando al frente para ajustar izquierda/derecha y altura arriba/abajo.' },
  { id: 'bottom', label: 'Inferior', tip: 'Vista desde el hemisferio inferior para colocar y revisar fuentes frente abajo, atrás abajo y debajo del oyente.' },
];

const EAR_HEIGHT_Y = 0;

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Translucent architectural obsidian equatorial horizon plane (y = 0, ear level)
 * allowing clear visual access into the lower hemisphere (-Y) for front-below and rear-below placement.
 */
function createVoltByteHorizonTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;

    // Soft translucent obsidian-glass horizon disc tint (lets -Y lower sources shine through clearly)
    const discGrad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.5);
    discGrad.addColorStop(0, 'rgba(14, 15, 24, 0.34)');
    discGrad.addColorStop(0.75, 'rgba(10, 11, 18, 0.24)');
    discGrad.addColorStop(1, 'rgba(7, 7, 10, 0.04)');
    ctx.fillStyle = discGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle ambient dual-tint horizon glow (VoltByte Violet left / Crimson right)
    const violetGlow = ctx.createRadialGradient(size * 0.2, size * 0.52, 12, size * 0.2, size * 0.52, size * 0.42);
    violetGlow.addColorStop(0, 'rgba(139, 92, 246, 0.14)');
    violetGlow.addColorStop(1, 'rgba(7, 7, 10, 0)');
    ctx.fillStyle = violetGlow;
    ctx.fillRect(0, 0, size, size);

    const crimsonGlow = ctx.createRadialGradient(size * 0.8, size * 0.52, 12, size * 0.8, size * 0.52, size * 0.42);
    crimsonGlow.addColorStop(0, 'rgba(225, 29, 72, 0.12)');
    crimsonGlow.addColorStop(1, 'rgba(7, 7, 10, 0)');
    ctx.fillStyle = crimsonGlow;
    ctx.fillRect(0, 0, size, size);

    // Fine architectural square grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
    ctx.lineWidth = 1;
    const divisions = 24;
    const step = size / divisions;
    for (let i = 0; i <= divisions; i++) {
      const p = Math.round(i * step) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // Concentric acoustic distance rings
    [0.12, 0.24, 0.36, 0.48].forEach((r, idx) => {
      ctx.strokeStyle = idx === 3 ? 'rgba(248, 250, 252, 0.28)' : 'rgba(248, 250, 252, 0.14)';
      ctx.lineWidth = idx === 3 ? 2 : 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, size * r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Radial compass degree ticks every 30°
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.22)';
    ctx.lineWidth = 1.25;
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      const r0 = size * 0.46;
      const r1 = size * 0.485;
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(rad) * r0, cy - Math.cos(rad) * r0);
      ctx.lineTo(cx + Math.sin(rad) * r1, cy - Math.cos(rad) * r1);
      ctx.stroke();
    }

    const axisStart = size * 0.085;

    // Forward (-Z) crisp white acoustic reference axis (starts outside head silhouette)
    const fwdGrad = ctx.createLinearGradient(cx, cy - axisStart, cx, 18);
    fwdGrad.addColorStop(0, 'rgba(248, 250, 252, 0.45)');
    fwdGrad.addColorStop(1, 'rgba(248, 250, 252, 0.06)');
    ctx.strokeStyle = fwdGrad;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy - axisStart);
    ctx.lineTo(cx, 18);
    ctx.stroke();

    // Rear (+Z) subtle slate-blue reference axis
    const rearGrad = ctx.createLinearGradient(cx, cy + axisStart, cx, size - 18);
    rearGrad.addColorStop(0, 'rgba(148, 163, 184, 0.32)');
    rearGrad.addColorStop(1, 'rgba(148, 163, 184, 0.05)');
    ctx.strokeStyle = rearGrad;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy + axisStart);
    ctx.lineTo(cx, size - 18);
    ctx.stroke();

    // Left (-X) violet axis & Right (+X) crimson axis
    const leftGrad = ctx.createLinearGradient(cx - axisStart, cy, 18, cy);
    leftGrad.addColorStop(0, 'rgba(167, 139, 250, 0.48)');
    leftGrad.addColorStop(1, 'rgba(167, 139, 250, 0.06)');
    ctx.strokeStyle = leftGrad;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - axisStart, cy);
    ctx.lineTo(18, cy);
    ctx.stroke();

    const rightGrad = ctx.createLinearGradient(cx + axisStart, cy, size - 18, cy);
    rightGrad.addColorStop(0, 'rgba(251, 113, 133, 0.48)');
    rightGrad.addColorStop(1, 'rgba(251, 113, 133, 0.06)');
    ctx.strokeStyle = rightGrad;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + axisStart, cy);
    ctx.lineTo(size - 18, cy);
    ctx.stroke();

    // Soft circular clearance around center listener head so grid never intersects the face
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const cutout = ctx.createRadialGradient(cx, cy, size * 0.045, cx, cy, size * 0.09);
    cutout.addColorStop(0, 'rgba(0, 0, 0, 1)');
    cutout.addColorStop(0.65, 'rgba(0, 0, 0, 0.85)');
    cutout.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = cutout;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

interface SourceVisualEntry {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  coreMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  dropLine: THREE.Line;
  floorDot: THREE.Mesh;
  leftNode: THREE.Group;
  leftHitMesh: THREE.Mesh;
  rightNode: THREE.Group;
  rightHitMesh: THREE.Mesh;
  stereoLinkLine: THREE.Line;
  occlusionShield: THREE.Mesh;
}

interface DragTarget {
  kind: 'anchor' | 'stereoL' | 'stereoR';
  channelId: string;
  plane: THREE.Plane;
}

const _dragHit = new THREE.Vector3();
const _camDir = new THREE.Vector3();

export const Stage3D: React.FC<Stage3DProps> = ({
  channels,
  selectedChannelId,
  headRotation,
  reflections,
  trajectoryPoints = [],
  motionRecording = false,
  onSelectChannel,
  onDragChannelPosition,
  viewMode,
  onChangeViewMode,
  zoomRange,
  onChangeZoomRange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  const channelsRef = useRef(channels);
  const selectedIdRef = useRef(selectedChannelId);
  const headRotationRef = useRef(headRotation);
  const reflectionsRef = useRef(reflections);
  const trajectoryRef = useRef(trajectoryPoints);
  const onSelectRef = useRef(onSelectChannel);
  const onDragPosRef = useRef(onDragChannelPosition);
  const viewModeRef = useRef(viewMode);
  const zoomRangeRef = useRef(zoomRange);

  const syncSceneRef = useRef<(() => void) | null>(null);
  const applyCameraRef = useRef<((mode: CameraViewMode, zoom: ZoomRangeMeters) => void) | null>(
    null,
  );

  channelsRef.current = channels;
  selectedIdRef.current = selectedChannelId;
  headRotationRef.current = headRotation;
  reflectionsRef.current = reflections;
  trajectoryRef.current = trajectoryPoints;
  onSelectRef.current = onSelectChannel;
  onDragPosRef.current = onDragChannelPosition;
  viewModeRef.current = viewMode;
  zoomRangeRef.current = zoomRange;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 220);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07070a);
    scene.fog = new THREE.FogExp2(0x07070a, 0.014);

    const camera = new THREE.PerspectiveCamera(width < height ? 58 : 40, width / height, 0.1, 160);
    camera.position.set(0, 6.4, 9.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvasEl = renderer.domElement;
    canvasEl.style.display = 'block';
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(canvasEl);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Natural neutral-warm 3-point photographic studio lighting (no neon color wash)
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x161822, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6ec, 1.85);
    keyLight.position.set(5, 10, 7);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.radius = 3;
    }
    scene.add(keyLight);

    // Clean studio facial fill light illuminating sculpted face, brow, nose & front yokes (-Z)
    const frontFill = new THREE.DirectionalLight(0xe6ecf8, 1.15);
    frontFill.position.set(-5.5, 4.5, -8.5);
    scene.add(frontFill);

    // Crisp photographic rim light carving out brushed steel headband & earcup bevels
    const rimLight = new THREE.DirectionalLight(0xd4dff5, 0.85);
    rimLight.position.set(7.5, 5.5, -6.5);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, canvasEl);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 1.6;
    controls.maxDistance = 54;
    controls.minPolarAngle = 0.06;
    controls.maxPolarAngle = Math.PI - 0.06;
    controls.target.set(0, 0, 0);

    // Translucent equatorial acoustic horizon plane (y = 0) so lower-hemisphere (-Y) sounds remain clearly visible
    const floorTex = createVoltByteHorizonTexture(renderer.capabilities.getMaxAnisotropy());
    const floorGeo = new THREE.PlaneGeometry(12, 12);
    const floorMat = new THREE.MeshBasicMaterial({
      map: floorTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.renderOrder = -1;
    scene.add(floorMesh);

    // Full 360° upper (+Y) and lower (-Y) spherical acoustic meridian cage
    const domeGroup = new THREE.Group();
    const domeMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.1,
    });
    const lowerDomeMat = new THREE.LineBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.18,
    });
    const makeFullMeridian = (rotY: number) => {
      const upperPts: THREE.Vector3[] = [];
      const lowerPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI;
        upperPts.push(new THREE.Vector3(Math.cos(a) * 5.8, Math.sin(a) * 4.8, 0));
        lowerPts.push(new THREE.Vector3(Math.cos(a) * 5.8, -Math.sin(a) * 4.8, 0));
      }
      const upperLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(upperPts), domeMat);
      upperLine.rotation.y = rotY;
      const lowerLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(lowerPts),
        lowerDomeMat,
      );
      lowerLine.rotation.y = rotY;
      domeGroup.add(upperLine);
      domeGroup.add(lowerLine);
    };
    makeFullMeridian(0);
    makeFullMeridian(Math.PI / 2);

    const makeLatRing = (radius: number, y: number, mat: THREE.LineBasicMaterial) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
      }
      domeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
    };
    // Upper hemisphere latitude rings
    makeLatRing(4.6, 2.4, domeMat);
    makeLatRing(2.1, 4.15, domeMat);
    // Lower hemisphere latitude rings (frente abajo / atrás abajo / nadir space)
    makeLatRing(4.6, -2.4, lowerDomeMat);
    makeLatRing(2.1, -4.15, lowerDomeMat);

    // Subtle vertical Zenith (+Y) to Nadir (-Y) reference axis
    domeGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 4.8, 0),
          new THREE.Vector3(0, -4.8, 0),
        ]),
        lowerDomeMat,
      ),
    );
    scene.add(domeGroup);

    // Live 6-wall acoustic reflection perimeter outlines (0 = wall hidden)
    const wallGroup = new THREE.Group();
    scene.add(wallGroup);
    const wallLoopMat = new THREE.LineBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.28,
    });
    const wallCapMat = new THREE.LineBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.2,
    });
    const wallLoops = new Map<WallKey, THREE.LineLoop>();
    for (const key of WALL_KEYS) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const mat = key === 'ceiling' || key === 'floor' ? wallCapMat : wallLoopMat;
      const loop = new THREE.LineLoop(geo, mat);
      wallGroup.add(loop);
      wallLoops.set(key, loop);
    }

    const listenerRig = buildStudioListenerRig(
      EAR_HEIGHT_Y,
      renderer.capabilities.getMaxAnisotropy(),
    );
    scene.add(listenerRig.root);

    const sourcesGroup = new THREE.Group();
    scene.add(sourcesGroup);
    const sourceEntries = new Map<string, SourceVisualEntry>();

    // Selected channel 3D animation trajectory orbital path
    const trajGeo = new THREE.BufferGeometry();
    const trajMat = new THREE.LineBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.82,
    });
    const trajectoryLine = new THREE.Line(trajGeo, trajMat);
    trajectoryLine.visible = false;
    scene.add(trajectoryLine);

    // Sculpted acoustic beacon geometries
    const coreGeo = new THREE.SphereGeometry(0.22, 24, 20);
    const ringGeo = new THREE.TorusGeometry(0.34, 0.022, 10, 32);
    const haloGeo = new THREE.TorusGeometry(0.49, 0.018, 10, 36);
    const hitGeo = new THREE.SphereGeometry(0.68, 12, 10);
    const subHitGeo = new THREE.SphereGeometry(0.48, 10, 8);
    const subCoreGeo = new THREE.SphereGeometry(0.135, 16, 12);
    const subRingGeo = new THREE.TorusGeometry(0.2, 0.018, 8, 22);
    const floorDotGeo = new THREE.CircleGeometry(0.16, 20);
    const occShieldGeo = new THREE.CircleGeometry(0.42, 24);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    const leftSubMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x4c1d95,
      roughness: 0.22,
      metalness: 0.4,
    });
    const rightSubMat = new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0x881337,
      roughness: 0.22,
      metalness: 0.4,
    });
    const subMetalRingMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.2,
      metalness: 0.88,
    });

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const applyCameraView = (mode: CameraViewMode, zoom: ZoomRangeMeters) => {
      const scale = zoom / 6;
      floorMesh.scale.set(scale, scale, 1);
      domeGroup.scale.set(scale, Math.max(0.7, scale * 0.82), scale);

      const camDist = zoom * 1.24;
      controls.target.set(0, 0, 0);

      if (mode === 'top') {
        camera.position.set(0, camDist * 1.32, 0.01);
      } else if (mode === 'side') {
        camera.position.set(camDist * 1.24, 0, 0);
      } else if (mode === 'rear') {
        camera.position.set(0, camDist * 0.14, camDist * 1.18);
      } else if (mode === 'bottom') {
        camera.position.set(camDist * 0.54, -camDist * 0.66, camDist * 0.92);
      } else {
        camera.position.set(camDist * 0.72, camDist * 0.32, camDist * 1.12);
      }
      camera.lookAt(0, 0, 0);
      controls.update();
      requestRender();
    };

    const syncSceneObjects = () => {
      const list = channelsRef.current;
      const selectedId = selectedIdRef.current;
      const headRot = headRotationRef.current;

      listenerRig.headPivot.rotation.set(
        THREE.MathUtils.degToRad(headRot.pitch),
        THREE.MathUtils.degToRad(-headRot.yaw),
        THREE.MathUtils.degToRad(-headRot.roll),
        'YXZ',
      );

      // Sync 6-wall reflection room boundaries (0 = sin pared -> hidden; floor extends into -Y)
      const refl = reflectionsRef.current;
      const wL = refl.walls.left > 0.01 ? -refl.walls.left : -Math.max(3, zoomRangeRef.current * 0.65);
      const wR = refl.walls.right > 0.01 ? refl.walls.right : Math.max(3, zoomRangeRef.current * 0.65);
      const wF = refl.walls.front > 0.01 ? -refl.walls.front : -Math.max(3, zoomRangeRef.current * 0.65);
      const wB = refl.walls.back > 0.01 ? refl.walls.back : Math.max(3, zoomRangeRef.current * 0.65);
      const yBottom =
        refl.walls.floor > 0.01 ? -refl.walls.floor : -Math.max(3, zoomRangeRef.current * 0.65);
      const yTop =
        refl.walls.ceiling > 0.01 ? refl.walls.ceiling : Math.max(3, zoomRangeRef.current * 0.65);

      const setQuad = (
        key: WallKey,
        visible: boolean,
        p0: [number, number, number],
        p1: [number, number, number],
        p2: [number, number, number],
        p3: [number, number, number],
      ) => {
        const loop = wallLoops.get(key);
        if (!loop) return;
        loop.visible = refl.enabled && visible;
        if (!loop.visible) return;
        const attr = loop.geometry.getAttribute('position') as THREE.BufferAttribute;
        attr.setXYZ(0, p0[0], p0[1], p0[2]);
        attr.setXYZ(1, p1[0], p1[1], p1[2]);
        attr.setXYZ(2, p2[0], p2[1], p2[2]);
        attr.setXYZ(3, p3[0], p3[1], p3[2]);
        attr.needsUpdate = true;
      };

      setQuad('left', refl.walls.left > 0.01, [wL, yBottom, wF], [wL, yBottom, wB], [wL, yTop, wB], [wL, yTop, wF]);
      setQuad('right', refl.walls.right > 0.01, [wR, yBottom, wF], [wR, yBottom, wB], [wR, yTop, wB], [wR, yTop, wF]);
      setQuad('front', refl.walls.front > 0.01, [wL, yBottom, wF], [wR, yBottom, wF], [wR, yTop, wF], [wL, yTop, wF]);
      setQuad('back', refl.walls.back > 0.01, [wL, yBottom, wB], [wR, yBottom, wB], [wR, yTop, wB], [wL, yTop, wB]);
      setQuad('ceiling', refl.walls.ceiling > 0.01, [wL, yTop, wF], [wR, yTop, wF], [wR, yTop, wB], [wL, yTop, wB]);
      setQuad('floor', refl.walls.floor > 0.01, [wL, yBottom, wF], [wR, yBottom, wF], [wR, yBottom, wB], [wL, yBottom, wB]);

      const activeIds = new Set(list.map((c) => c.id));
      for (const [id, entry] of sourceEntries.entries()) {
        if (!activeIds.has(id)) {
          sourcesGroup.remove(entry.group);
          sourcesGroup.remove(entry.dropLine);
          sourcesGroup.remove(entry.floorDot);
          sourcesGroup.remove(entry.leftNode);
          sourcesGroup.remove(entry.rightNode);
          sourcesGroup.remove(entry.stereoLinkLine);
          sourcesGroup.remove(entry.occlusionShield);
          (entry.coreMesh.material as THREE.Material).dispose();
          (entry.ringMesh.material as THREE.Material).dispose();
          (entry.haloMesh.material as THREE.Material).dispose();
          (entry.dropLine.geometry as THREE.BufferGeometry).dispose();
          (entry.dropLine.material as THREE.Material).dispose();
          (entry.floorDot.material as THREE.Material).dispose();
          (entry.stereoLinkLine.geometry as THREE.BufferGeometry).dispose();
          (entry.stereoLinkLine.material as THREE.Material).dispose();
          (entry.occlusionShield.material as THREE.Material).dispose();
          sourceEntries.delete(id);
        }
      }

      const beaconScale = Math.max(0.72, Math.min(2.2, zoomRangeRef.current / 7.5));

      for (const ch of list) {
        let entry = sourceEntries.get(ch.id);
        const col = new THREE.Color(ch.color);

        if (!entry) {
          const group = new THREE.Group();

          const coreMat = new THREE.MeshPhysicalMaterial({
            color: col,
            emissive: col.clone().multiplyScalar(0.32),
            roughness: 0.25,
            metalness: 0.15,
            clearcoat: 0.45,
          });
          const coreMesh = new THREE.Mesh(coreGeo, coreMat);
          group.add(coreMesh);

          const ringMat = new THREE.MeshStandardMaterial({
            color: 0xe2e8f0,
            roughness: 0.18,
            metalness: 0.9,
          });
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          ringMesh.rotation.x = Math.PI / 2;
          group.add(ringMesh);

          const haloMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.85,
          });
          const haloMesh = new THREE.Mesh(haloGeo, haloMat);
          haloMesh.rotation.x = Math.PI / 2;
          group.add(haloMesh);

          const hitMesh = new THREE.Mesh(hitGeo, hitMat);
          hitMesh.userData = { kind: 'anchor', channelId: ch.id };
          group.add(hitMesh);

          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(),
            new THREE.Vector3(),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.36,
          });
          const dropLine = new THREE.Line(lineGeo, lineMat);

          const floorDotMat = new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.48,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const floorDot = new THREE.Mesh(floorDotGeo, floorDotMat);
          floorDot.rotation.x = -Math.PI / 2;

          // Stereo L & R sub-points
          const leftNode = new THREE.Group();
          leftNode.add(new THREE.Mesh(subCoreGeo, leftSubMat));
          const leftSubRing = new THREE.Mesh(subRingGeo, subMetalRingMat);
          leftSubRing.rotation.x = Math.PI / 2;
          leftNode.add(leftSubRing);
          const leftHitMesh = new THREE.Mesh(subHitGeo, hitMat);
          leftHitMesh.userData = { kind: 'stereoL', channelId: ch.id };
          leftNode.add(leftHitMesh);

          const rightNode = new THREE.Group();
          rightNode.add(new THREE.Mesh(subCoreGeo, rightSubMat));
          const rightSubRing = new THREE.Mesh(subRingGeo, subMetalRingMat);
          rightSubRing.rotation.x = Math.PI / 2;
          rightNode.add(rightSubRing);
          const rightHitMesh = new THREE.Mesh(subHitGeo, hitMat);
          rightHitMesh.userData = { kind: 'stereoR', channelId: ch.id };
          rightNode.add(rightHitMesh);

          const stereoLinkGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
          ]);
          const stereoLinkMat = new THREE.LineBasicMaterial({
            color: 0xe2e8f0,
            transparent: true,
            opacity: 0.45,
          });
          const stereoLinkLine = new THREE.Line(stereoLinkGeo, stereoLinkMat);

          const occMat = new THREE.MeshBasicMaterial({
            color: 0x64748b,
            transparent: true,
            opacity: 0.0,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const occlusionShield = new THREE.Mesh(occShieldGeo, occMat);

          sourcesGroup.add(group);
          sourcesGroup.add(dropLine);
          sourcesGroup.add(floorDot);
          sourcesGroup.add(leftNode);
          sourcesGroup.add(rightNode);
          sourcesGroup.add(stereoLinkLine);
          sourcesGroup.add(occlusionShield);

          entry = {
            group,
            hitMesh,
            coreMesh,
            ringMesh,
            haloMesh,
            dropLine,
            floorDot,
            leftNode,
            leftHitMesh,
            rightNode,
            rightHitMesh,
            stereoLinkLine,
            occlusionShield,
          };
          sourceEntries.set(ch.id, entry);
        }

        const isSelected = ch.id === selectedId;
        const pts = computeStereoPointPositions(ch.position, ch.isStereo);

        const cx = pts.center.x;
        const cy = pts.center.y + EAR_HEIGHT_Y;
        const cz = pts.center.z;

        entry.group.position.set(cx, cy, cz);
        entry.group.scale.setScalar(beaconScale * (isSelected ? 1.18 : 0.92));
        entry.haloMesh.visible = isSelected;

        const coreMat = entry.coreMesh.material as THREE.MeshPhysicalMaterial;
        coreMat.color.copy(col);
        coreMat.emissive.copy(col).multiplyScalar(ch.mute ? 0.04 : isSelected ? 0.48 : 0.22);
        coreMat.opacity = ch.mute ? 0.35 : 1;
        coreMat.transparent = ch.mute;

        const haloMat = entry.haloMesh.material as THREE.MeshBasicMaterial;
        haloMat.color.copy(col);

        // Vertical reference stem connects source (above OR below) to the y=0 equatorial plane
        const posAttr = entry.dropLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(0, cx, cy, cz);
        posAttr.setXYZ(1, cx, 0, cz);
        posAttr.needsUpdate = true;
        const dropLineMat = entry.dropLine.material as THREE.LineBasicMaterial;
        dropLineMat.color.copy(col);
        dropLineMat.opacity = cy < -0.05 ? 0.56 : 0.38;

        entry.floorDot.position.set(cx, cy < 0 ? -0.008 : 0.008, cz);
        entry.floorDot.scale.setScalar(beaconScale);
        (entry.floorDot.material as THREE.MeshBasicMaterial).color.copy(col);

        const showStereoPts = ch.isStereo && (ch.position.stereoWidth > 1 || !ch.position.stereoLinked);
        entry.leftNode.visible = showStereoPts;
        entry.rightNode.visible = showStereoPts;
        entry.stereoLinkLine.visible = showStereoPts;

        if (showStereoPts) {
          const lx = pts.left.x;
          const ly = pts.left.y + EAR_HEIGHT_Y;
          const lz = pts.left.z;

          const rx = pts.right.x;
          const ry = pts.right.y + EAR_HEIGHT_Y;
          const rz = pts.right.z;

          entry.leftNode.position.set(lx, ly, lz);
          entry.rightNode.position.set(rx, ry, rz);
          entry.leftNode.scale.setScalar(beaconScale * (isSelected ? 1.08 : 0.78));
          entry.rightNode.scale.setScalar(beaconScale * (isSelected ? 1.08 : 0.78));

          const linkAttr = entry.stereoLinkLine.geometry.getAttribute(
            'position',
          ) as THREE.BufferAttribute;
          linkAttr.setXYZ(0, lx, ly, lz);
          linkAttr.setXYZ(1, cx, cy, cz);
          linkAttr.setXYZ(2, rx, ry, rz);
          linkAttr.needsUpdate = true;
          (entry.stereoLinkLine.material as THREE.LineBasicMaterial).opacity = isSelected
            ? 0.68
            : 0.24;
        }

        const occ = ch.position.occlusion;
        entry.occlusionShield.visible = occ > 0.02;
        if (occ > 0.02) {
          entry.occlusionShield.position.set(cx * 0.55, cy * 0.55, cz * 0.55);
          entry.occlusionShield.lookAt(0, EAR_HEIGHT_Y, 0);
          entry.occlusionShield.scale.setScalar(beaconScale * (0.65 + occ * 0.85));
          (entry.occlusionShield.material as THREE.MeshBasicMaterial).opacity = occ * 0.52;
        }
      }

      // 3D Trajectory Ribbon for selected channel (full upper & lower hemispheres)
      const trajPts = trajectoryRef.current;
      if (trajPts.length >= 2) {
        const selCh = list.find((c) => c.id === selectedId);
        trajMat.color.set(selCh?.color ?? '#A78BFA');
        const verts = new Float32Array(trajPts.length * 3);
        for (let i = 0; i < trajPts.length; i++) {
          verts[i * 3] = trajPts[i].x;
          verts[i * 3 + 1] = trajPts[i].y + EAR_HEIGHT_Y;
          verts[i * 3 + 2] = trajPts[i].z;
        }
        trajGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
        trajGeo.computeBoundingSphere();
        trajectoryLine.visible = true;
      } else {
        trajectoryLine.visible = false;
      }

      requestRender();
    };

    syncSceneRef.current = syncSceneObjects;
    applyCameraRef.current = applyCameraView;

    // Interactive 3D Raycast Selection & Direct Dragging (Capture Phase before OrbitControls)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let activeDrag: DragTarget | null = null;
    let didMoveDuringDrag = false;
    let lastCommittedPatch: Partial<ChannelPosition> | null = null;

    const setPointerNDC = (e: PointerEvent) => {
      const rect = canvasEl.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const collectHitMeshes = (): THREE.Object3D[] => {
      const hitMeshes: THREE.Object3D[] = [];
      for (const [chId, entry] of sourceEntries.entries()) {
        hitMeshes.push(entry.hitMesh);
        if (chId === selectedIdRef.current && entry.leftNode.visible) {
          hitMeshes.push(entry.leftHitMesh, entry.rightHitMesh);
        }
      }
      return hitMeshes;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      setPointerNDC(e);
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(collectHitMeshes(), false);
      if (hits.length === 0) return;

      const hitObj = hits[0].object;
      const kind = hitObj.userData.kind as DragTarget['kind'];
      const chId = hitObj.userData.channelId as string;
      if (!chId) return;

      e.stopImmediatePropagation();
      e.preventDefault();

      onSelectRef.current(chId);

      const hitPoint = hits[0].point;
      let plane: THREE.Plane;
      if (viewModeRef.current === 'side' || e.shiftKey) {
        camera.getWorldDirection(_camDir);
        _camDir.y = 0;
        if (_camDir.lengthSq() < 1e-4) _camDir.set(0, 0, -1);
        _camDir.normalize();
        plane = new THREE.Plane().setFromNormalAndCoplanarPoint(_camDir, hitPoint);
      } else if (viewModeRef.current === 'rear') {
        plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -hitPoint.z);
      } else {
        plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hitPoint.y);
      }

      activeDrag = { kind, channelId: chId, plane };
      didMoveDuringDrag = false;
      lastCommittedPatch = null;
      controls.enabled = false;
      canvasEl.setPointerCapture(e.pointerId);
      canvasEl.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      setPointerNDC(e);
      raycaster.setFromCamera(pointer, camera);

      if (!activeDrag) {
        const hoverHits = raycaster.intersectObjects(collectHitMeshes(), false);
        canvasEl.style.cursor = hoverHits.length > 0 ? 'grab' : 'default';
        return;
      }

      if (!raycaster.ray.intersectPlane(activeDrag.plane, _dragHit)) return;

      const ch = channelsRef.current.find((c) => c.id === activeDrag!.channelId);
      if (!ch) return;

      const maxBound = Math.min(30, zoomRangeRef.current);
      const wx = clamp(_dragHit.x, -maxBound, maxBound);
      const wy = clamp(_dragHit.y - EAR_HEIGHT_Y, -maxBound, maxBound);
      const wz = clamp(_dragHit.z, -maxBound, maxBound);
      const polar = cartesianToPolar(wx, wy, wz);

      didMoveDuringDrag = true;

      if (activeDrag.kind === 'anchor') {
        const azScale = Math.max(0.2, ch.position.azimuthScale);
        const distScale = Math.max(0.01, ch.position.distanceScale);
        const baseAz = wrapAzimuthDeg(polar.azimuth / azScale);
        const baseDist = clamp(Number((polar.distance / distScale).toFixed(2)), 0.1, 30);
        const baseEl = polar.elevation;
        const patch: Partial<ChannelPosition> = {
          azimuth: baseAz,
          elevation: baseEl,
          distance: baseDist,
          x: Number(wx.toFixed(3)),
          y: Number(wy.toFixed(3)),
          z: Number(wz.toFixed(3)),
        };
        lastCommittedPatch = patch;
        onDragPosRef.current(ch.id, patch, false);
      } else if (ch.isStereo) {
        const eff = computeEffectivePosition(ch.position);
        const deltaAz = wrapAzimuthDeg(polar.azimuth - eff.azimuth);
        const deltaEl = clamp(Number((polar.elevation - eff.elevation).toFixed(1)), -90, 90);

        if (ch.position.stereoLinked) {
          const nextWidth = clamp(Math.round(Math.abs(deltaAz) * 2), 0, 180);
          const patch: Partial<ChannelPosition> = {
            stereoWidth: nextWidth,
            stereoLeftOffset: { azimuth: -nextWidth / 2, elevation: 0 },
            stereoRightOffset: { azimuth: nextWidth / 2, elevation: 0 },
          };
          lastCommittedPatch = patch;
          onDragPosRef.current(ch.id, patch, false);
        } else if (activeDrag.kind === 'stereoL') {
          const patch: Partial<ChannelPosition> = {
            stereoLeftOffset: { azimuth: deltaAz, elevation: deltaEl },
          };
          lastCommittedPatch = patch;
          onDragPosRef.current(ch.id, patch, false);
        } else {
          const patch: Partial<ChannelPosition> = {
            stereoRightOffset: { azimuth: deltaAz, elevation: deltaEl },
          };
          lastCommittedPatch = patch;
          onDragPosRef.current(ch.id, patch, false);
        }
      }
    };

    const finishDrag = (e: PointerEvent) => {
      if (!activeDrag) return;
      const chId = activeDrag.channelId;
      activeDrag = null;
      controls.enabled = true;
      canvasEl.style.cursor = 'default';
      if (canvasEl.hasPointerCapture(e.pointerId)) {
        canvasEl.releasePointerCapture(e.pointerId);
      }
      if (didMoveDuringDrag && lastCommittedPatch) {
        onDragPosRef.current(chId, lastCommittedPatch, true);
      }
    };

    canvasEl.addEventListener('pointerdown', onPointerDown, true);
    canvasEl.addEventListener('pointermove', onPointerMove);
    canvasEl.addEventListener('pointerup', finishDrag);
    canvasEl.addEventListener('pointercancel', finishDrag);

    const onControlsChange = () => requestRender();
    controls.addEventListener('change', onControlsChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
      requestRender();
    };
    canvasEl.addEventListener('webglcontextlost', onContextLost);
    canvasEl.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, Math.floor(entry.contentRect.width));
        const h = Math.max(100, Math.floor(entry.contentRect.height));
        camera.fov = w < h ? 58 : 40;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        canvasEl.style.width = '100%';
        canvasEl.style.height = '100%';
        controls.update();
        renderer.render(scene, camera);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    applyCameraView(viewModeRef.current, zoomRangeRef.current);
    syncSceneObjects();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      canvasEl.removeEventListener('pointerdown', onPointerDown, true);
      canvasEl.removeEventListener('pointermove', onPointerMove);
      canvasEl.removeEventListener('pointerup', finishDrag);
      canvasEl.removeEventListener('pointercancel', finishDrag);
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('webglcontextrestored', onContextRestored);

      floorGeo.dispose();
      floorMat.dispose();
      floorTex.dispose();
      domeGroup.children.forEach((child) => {
        if (child instanceof THREE.Line) child.geometry.dispose();
      });
      domeMat.dispose();
      lowerDomeMat.dispose();
      listenerRig.dispose();
      wallLoops.forEach((loop) => loop.geometry.dispose());
      wallLoopMat.dispose();
      wallCapMat.dispose();
      trajGeo.dispose();
      trajMat.dispose();
      coreGeo.dispose();
      ringGeo.dispose();
      haloGeo.dispose();
      hitGeo.dispose();
      subHitGeo.dispose();
      subCoreGeo.dispose();
      subRingGeo.dispose();
      floorDotGeo.dispose();
      occShieldGeo.dispose();
      hitMat.dispose();
      leftSubMat.dispose();
      rightSubMat.dispose();
      subMetalRingMat.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    syncSceneRef.current?.();
  }, [channels, selectedChannelId, headRotation, reflections, trajectoryPoints, zoomRange]);

  useEffect(() => {
    applyCameraRef.current?.(viewMode, zoomRange);
  }, [viewMode, zoomRange]);

  const selectedChannel = channels.find((c) => c.id === selectedChannelId) ?? null;

  return (
    <section
      aria-label="Escena espacial 3D"
      className="relative flex flex-col flex-1 h-full w-full min-w-0 min-h-0 bg-[#07070A] overflow-hidden"
    >
      {/* Minimalist floating top camera & zoom controls */}
      <div className="pointer-events-none absolute inset-x-3 top-2.5 z-10 flex flex-wrap items-center justify-between gap-1.5">
        <div
          role="group"
          aria-label="Vista de cámara"
          className="pointer-events-auto flex items-center gap-0.5 rounded-md bg-[#0E0F15]/95 p-0.5 border border-[#232634]"
        >
          {VIEW_OPTIONS.map((v) => (
            <button
              key={v.id}
              type="button"
              data-tip={v.tip}
              data-tip-title={`Vista ${v.label}`}
              onClick={() => onChangeViewMode(v.id)}
              className={`px-2 py-1 text-[11px] font-medium rounded studio-transition whitespace-nowrap shrink-0 ${
                viewMode === v.id
                  ? 'bg-[#F8FAFC] text-[#07070A]'
                  : 'text-[#9498AB] hover:text-[#F8FAFC] hover:bg-[#191B26]'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Escala de distancia en metros"
          className="pointer-events-auto flex items-center gap-0.5 rounded-md bg-[#0E0F15]/95 p-0.5 border border-[#232634]"
        >
          {ZOOM_OPTIONS.map((z) => (
            <button
              key={z}
              type="button"
              data-tip={`Ajusta el radio visible de la sala acústica 3D a ${z} metros.`}
              data-tip-title={`Escala ${z} m`}
              onClick={() => onChangeZoomRange(z)}
              className={`px-1.5 py-1 text-[11px] font-mono tabular-nums rounded studio-transition whitespace-nowrap shrink-0 ${
                zoomRange === z
                  ? 'bg-[#8B5CF6]/25 text-[#F8FAFC] border border-[#8B5CF6]/50'
                  : 'text-[#9498AB] hover:text-[#F8FAFC]'
              }`}
            >
              {z}m
            </button>
          ))}
        </div>
      </div>

      {/* Dedicated WebGL Canvas Container */}
      <div
        ref={mountRef}
        data-testid="orbita-stage-3d"
        className="w-full h-full flex-1 min-h-0"
      />

      {webglLost && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07070A]/95 text-center p-6">
          <p className="text-sm font-semibold text-[#F8FAFC]">Contexto WebGL pausado</p>
          <p className="mt-1 text-xs text-[#9498AB]">
            Restaurando el visor espacial 3D automáticamente.
          </p>
        </div>
      )}

      {/* Minimalist bottom orientation & coordinates strip */}
      <div className="pointer-events-none absolute inset-x-3 bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9498AB]">
        <div className="flex items-center gap-2 bg-[#0B0C11]/92 px-2.5 py-1 rounded-md border border-[#222533]">
          <span className="text-[#A78BFA] font-medium">Izq (-X)</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#F8FAFC]">Frente (-Z)</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#FB7185] font-medium">Der (+X)</span>
          {motionRecording ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#FB7185] font-medium">Grabando movimiento</span>
            </>
          ) : (
            <>
              <span aria-hidden="true" className="hidden xl:inline">·</span>
              <span className="hidden xl:inline text-[#74798F]">
                Shift: arriba / abajo (±Y)
              </span>
            </>
          )}
        </div>

        {selectedChannel && (
          <div className="flex items-center gap-2 bg-[#0B0C11]/92 px-2.5 py-1 rounded-md border border-[#222533] font-mono tabular-nums">
            <span className="font-sans font-medium text-[#F8FAFC] truncate max-w-[120px]">
              {selectedChannel.name}
            </span>
            <span aria-hidden="true">·</span>
            <span>Az {selectedChannel.position.azimuth.toFixed(0)}°</span>
            <span aria-hidden="true">·</span>
            <span>El {selectedChannel.position.elevation.toFixed(0)}°</span>
            <span aria-hidden="true">·</span>
            <span>{selectedChannel.position.distance.toFixed(1)} m</span>
          </div>
        )}
      </div>
    </section>
  );
};
