import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { EVENTS, ROAD_STOPS, RoadStop } from '../data/festData';

const LeonidaAoMotionShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uNear: { value: 0.05 },
    uFar: { value: 820.0 },
    uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(48 * 0.5)) },
    uAspect: { value: 16 / 9 },
    uSunViewDir: { value: new THREE.Vector3(0.4, 0.3, -0.8).normalize() },
    uBlur: { value: 0.0 },
    uTime: { value: 0.0 },
    uIsMobile: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uNear;
    uniform float uFar;
    uniform float uTanHalfFov;
    uniform float uAspect;
    uniform vec3 uSunViewDir;
    uniform float uBlur;
    uniform float uTime;
    uniform float uIsMobile;
    varying vec2 vUv;

    float getViewZ(vec2 uv) {
      float d = texture2D(tDepth, clamp(uv, 0.001, 0.999)).x;
      float zNdc = d * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / (uFar + uNear - zNdc * (uFar - uNear));
    }

    vec3 getViewPos(vec2 uv, float viewZ) {
      vec2 ndc = uv * 2.0 - 1.0;
      return vec3(
        ndc.x * uAspect * uTanHalfFov * viewZ,
        ndc.y * uTanHalfFov * viewZ,
        -viewZ
      );
    }

    vec2 projectToUv(vec3 viewPos) {
      float z = max(0.05, -viewPos.z);
      return vec2(
        viewPos.x / (z * uAspect * uTanHalfFov),
        viewPos.y / (z * uTanHalfFov)
      ) * 0.5 + 0.5;
    }

    void main() {
      vec4 baseCol = texture2D(tDiffuse, vUv);

      // 1. Speed-Reactive Radial Motion Blur + Subtle Chromatic Edge Split (3-tap fast path)
      vec3 col = baseCol.rgb;
      vec2 radial = vUv - vec2(0.5, 0.42);
      float rDist = length(radial);
      if (uBlur > 0.003) {
        float edgeMask = smoothstep(0.16, 0.72, rDist);
        vec2 stepVec = radial * uBlur * edgeMask * 0.38;
        vec2 caShift = radial * uBlur * edgeMask * 0.045;
        vec3 s1 = texture2D(tDiffuse, clamp(vUv - stepVec, 0.001, 0.999)).rgb;
        vec3 s2 = texture2D(tDiffuse, clamp(vUv - stepVec * 2.0, 0.001, 0.999)).rgb;
        col = (col + s1 + s2) * 0.333333;
        col.r = mix(col.r, texture2D(tDiffuse, clamp(vUv - caShift, 0.001, 0.999)).r, 0.38);
        col.b = mix(col.b, texture2D(tDiffuse, clamp(vUv + caShift, 0.001, 0.999)).b, 0.38);
      }

      float centerZ = getViewZ(vUv);
      if (centerZ < 65.0 && uBlur < 0.025 && uIsMobile < 0.5) {
        vec2 texel = 1.0 / uResolution;
        float radius = clamp(20.0 / max(centerZ, 3.0), 2.0, 7.0);
        float occ = 0.0;

        const vec2 dirs[3] = vec2[3](
          vec2(0.866, 0.5),
          vec2(-0.866, 0.5),
          vec2(0.0, -1.0)
        );

        for (int i = 0; i < 3; i++) {
          vec2 sampleUv = clamp(vUv + dirs[i] * texel * radius, 0.002, 0.998);
          float sampleZ = getViewZ(sampleUv);
          float dz = centerZ - sampleZ;
          float rangeCheck = smoothstep(2.4, 0.12, abs(dz));
          occ += step(0.04, dz) * rangeCheck;
        }

        float ao = 1.0 - (occ / 3.0) * 0.42 * smoothstep(65.0, 18.0, centerZ);
        col *= ao;
      }

      // 4. Soft Sunset/Neon Highlight Glow, Vice City Film Color Grade & Vignette
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col += col * max(0.0, luma - 0.78) * 0.34;
      col += vec3(0.04, 0.012, -0.01) * smoothstep(0.45, 1.0, luma);
      col *= mix(vec3(0.92, 0.88, 1.12), vec3(1.0), smoothstep(0.0, 0.38, luma));
      float vig = 1.0 - smoothstep(0.42, 0.98, rDist) * (0.24 + min(0.18, uBlur * 2.2));
      col *= vig;

      gl_FragColor = vec4(col, baseCol.a);
    }
  `,
};

export interface WorldCallbacks {
  onStopChange: (stop: RoadStop | null, progress: number) => void;
  onSpeedChange: (mph: number, direction: 'DRIVE' | 'REVERSE' | 'PARK') => void;
  onSelectStop: (stopId: string) => void;
  onCollision?: () => void;
  onPassCar?: () => void;
  onCarReady?: () => void;
  onWorldReady?: () => void;
  onLoadProgress?: (pct: number) => void;
}

interface Landmark {
  stop: RoadStop;
  mesh: THREE.Group;
  hitMesh: THREE.Mesh;
}

interface NpcCar {
  group: THREE.Group;
  t: number;
  speed: number;
  baseLane: number;
  laneOffset: number;
  avoidLane: number | null;
}

interface NpcPedestrian {
  group: THREE.Group;
  mixer?: THREE.AnimationMixer;
  baseT: number;
  sideOffset: number;
  walkSpeed: number;
}

export class LeonidaWorld {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private roadCurve: THREE.CatmullRomCurve3;
  private carGroup: THREE.Group;
  private carBody: THREE.Group;
  private frontWheels: THREE.Group[] = [];
  private allWheels: THREE.Mesh[] = [];
  private taillights: THREE.Mesh[] = [];
  private playerHeadlights: THREE.Mesh[] = [];
  private playerBrakeSprites: THREE.Sprite[] = [];
  private headlightFlareTex?: THREE.CanvasTexture;
  private brakelightFlareTex?: THREE.CanvasTexture;
  private landmarks: Landmark[] = [];
  private npcCars: NpcCar[] = [];
  private plazaShowCars: THREE.Group[] = [];
  private pedestrians: NpcPedestrian[] = [];
  private luciaMixer: THREE.AnimationMixer | null = null;
  private luciaSpot: THREE.Group | null = null;
  private luciaModel: THREE.Object3D | null = null;
  private luciaBasePos = new THREE.Vector3();
  private luciaBaseRotY = 0;
  private luciaTmpQuat = new THREE.Quaternion();
  private luciaTmpEuler = new THREE.Euler();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _p = new THREE.Vector3();
  private readonly _tan = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _pos = new THREE.Vector3();
  private readonly _look = new THREE.Vector3();
  private readonly _playerPos = new THREE.Vector3();
  private readonly _laneNextPos = new THREE.Vector3();
  private readonly _camPos = new THREE.Vector3();
  private readonly _camLook = new THREE.Vector3();
  private readonly _targetLampPos = new THREE.Vector3();
  private readonly _targetBoardPos = new THREE.Vector3();
  private luciaBones: {
    head?: { bone: THREE.Object3D; rest: THREE.Quaternion };
    spine?: { bone: THREE.Object3D; rest: THREE.Quaternion };
  } = {};
  private sunLight!: THREE.DirectionalLight;
  private sunTarget = new THREE.Object3D();
  private hemiLight!: THREE.HemisphereLight;
  private carHeadlight?: THREE.SpotLight;
  private carHeadlightTarget = new THREE.Object3D();
  private carHeadlightR?: THREE.SpotLight;
  private carHeadlightTargetR = new THREE.Object3D();
  private carBrakeLight?: THREE.PointLight;
  private carNeonLight?: THREE.PointLight;
  private streetLampSpot?: THREE.SpotLight;
  private streetLampTarget = new THREE.Object3D();
  private boardPoolLight?: THREE.SpotLight;
  private boardPoolTarget = new THREE.Object3D();
  private lampBulbPositions: { pos: THREE.Vector3; target: THREE.Vector3 }[] = [];
  private oceanMap!: THREE.Texture;
  private oceanBump!: THREE.Texture;
  private maxAniso = 1;
  private composer?: EffectComposer;
  private aoMotionPass?: ShaderPass;
  private useComposer = false;
  private readonly isPhone: boolean;
  private cullableObjects: { obj: THREE.Object3D; z: number }[] = [];
  private debugEl: HTMLDivElement | null = null;
  private debugFrames = 0;
  private debugLastSample = performance.now();
  private debugFps = 0;
  private motionBlurAmount = 0;
  private camRoll = 0;
  private camLateralLag = 0;
  private camLookCurrent = new THREE.Vector3();
  private camLookInit = false;
  private lastResizeW = 0;
  private lastResizeH = 0;
  private speedParticles!: THREE.Points;
  private speedParticleMat!: THREE.PointsMaterial;
  private rainLines!: THREE.LineSegments;
  private edgeStreaks?: THREE.LineSegments;
  private edgeStreakMat?: THREE.LineBasicMaterial;
  private loadLuciaFn?: (gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => void;
  private loadPedestrianGlbsFn?: (
    humanGltf: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null,
    michelleGltf: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null
  ) => void;
  private applySecondaryCarsFn?: (
    ferrariGltf: { scene: THREE.Group } | null,
    lamboGltf: { scene: THREE.Group } | null,
    p900Gltf: { scene: THREE.Group } | null,
    porscheGltf: { scene: THREE.Group } | null
  ) => void;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private readonly USE_GLB_WORLD = false;
  private isFirstPerson = false;
  private readonly PLAYER_MIN_T = 0.21;
  private readonly PLAYER_MAX_T = 0.996;

  private targetT = 0.21;
  private currentT = 0.21;
  private velocity = 0;
  private prevMph = 0;
  private baseLaneOffset = 2.45;
  private laneOffset = 2.45;
  private overtakeTargetLane: number | null = null;
  private steerInput = 0;
  private activeStopId: string | null = 'hero';
  private focusSideYaw = 0;
  private reverseCamBlend = 0;
  private finaleOrbitAngle = 0;
  private callbacks: WorldCallbacks;
  private clock = new THREE.Clock();
  private rafId = 0;

  private downX = 0;
  private downY = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: WorldCallbacks) {
    this.callbacks = callbacks;

    const shortestSide = Math.min(
      window.screen?.width || window.innerWidth,
      window.screen?.height || window.innerHeight
    );
    this.isPhone = window.matchMedia('(pointer: coarse)').matches && shortestSide < 768;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('phone-lite', this.isPhone);
    }

    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      const dbg = document.createElement('div');
      dbg.id = 'leonida-debug-overlay';
      dbg.style.cssText =
        'position:fixed;top:8px;left:8px;z-index:99999;padding:6px 10px;border-radius:6px;background:rgba(0,0,0,0.78);color:#00f0ff;font:600 12px/1.35 ui-monospace,monospace;pointer-events:none;border:1px solid rgba(0,240,255,0.4);';
      dbg.textContent = 'FPS: -- | Calls: -- | Tris: -- | Tex: --';
      document.body.appendChild(dbg);
      this.debugEl = dbg;
    }

    this.useComposer = false;
    const initialPr = this.isPhone
      ? Math.min(window.devicePixelRatio, 1.25)
      : Math.min(window.devicePixelRatio, 2);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isPhone,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(initialPr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.56;
    this.renderer.shadowMap.enabled = !this.isPhone;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1b1f2a, this.isPhone ? 0.015 : 0.0082);

    this.camera = new THREE.PerspectiveCamera(
      window.innerHeight > window.innerWidth ? 72 : 48,
      window.innerWidth / window.innerHeight,
      0.05,
      this.isPhone ? 140 : 820
    );

    if (!this.isPhone) {
      const pr = this.renderer.getPixelRatio();
      const rtW = Math.max(1, Math.floor(window.innerWidth * pr));
      const rtH = Math.max(1, Math.floor(window.innerHeight * pr));
      const depthTex1 = new THREE.DepthTexture(rtW, rtH);
      depthTex1.type = THREE.UnsignedShortType;
      const depthTex2 = new THREE.DepthTexture(rtW, rtH);
      depthTex2.type = THREE.UnsignedShortType;
      const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        depthTexture: depthTex1,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.renderTarget2.depthTexture = depthTex2;
      this.composer.setPixelRatio(pr);
      this.composer.setSize(window.innerWidth, window.innerHeight);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.aoMotionPass = new ShaderPass(LeonidaAoMotionShader);
      this.aoMotionPass.uniforms.uResolution.value.set(rtW, rtH);
      this.aoMotionPass.uniforms.uIsMobile.value = 0.0;
      this.aoMotionPass.uniforms.uAspect.value = this.camera.aspect;
      this.aoMotionPass.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
      this.composer.addPass(this.aoMotionPass);
      this.composer.addPass(new OutputPass());
    }

    this.roadCurve = this.createRoadCurve();
    this.setupEnvironmentAndLights();
    this.buildSkyAndOcean();
    this.buildRoadAndSidewalks();
    this.buildPalmsAndCity();

    this.carGroup = new THREE.Group();
    this.carBody = new THREE.Group();
    this.buildRealisticCar();
    this.scene.add(this.carGroup);

    this.buildLandmarks();
    this.spawnNpcTraffic();
    if (!this.isPhone) {
      this.spawnNpcPedestrians();
      this.buildSpeedParticles();
    }

    window.addEventListener('resize', this.onResize);
    document.addEventListener('fullscreenchange', this.onResize);
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp);

    void this.preloadAllModelsAndWarmup();
    this.animate();
  }

  private toRoadT(normProgress: number): number {
    return this.PLAYER_MIN_T + normProgress * (this.PLAYER_MAX_T - this.PLAYER_MIN_T);
  }

  private toNormProgress(roadT: number): number {
    return THREE.MathUtils.clamp(
      (roadT - this.PLAYER_MIN_T) / (this.PLAYER_MAX_T - this.PLAYER_MIN_T),
      0,
      1
    );
  }

  private createRoadCurve(): THREE.CatmullRomCurve3 {
    const pts = [
      new THREE.Vector3(-4, 0, 180),
      new THREE.Vector3(3, 0, 115),
      new THREE.Vector3(-2, 0, 55),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(4, 0, -65),
      new THREE.Vector3(-12, 0, -135),
      new THREE.Vector3(14, 0, -205),
      new THREE.Vector3(-15, 0, -275),
      new THREE.Vector3(12, 0, -345),
      new THREE.Vector3(-10, 0, -415),
      new THREE.Vector3(11, 0, -485),
      new THREE.Vector3(-8, 0, -555),
      new THREE.Vector3(4, 0, -620),
      new THREE.Vector3(0, 0, -680),
    ];
    return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  }

  private setupEnvironmentAndLights() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          varying vec3 vP;
          void main(){
            float h = normalize(vP).y;
            vec3 c = mix(vec3(0.65, 0.24, 0.28), vec3(0.14, 0.05, 0.24), smoothstep(-0.1, 0.35, h));
            c = mix(c, vec3(0.02, 0.01, 0.06), smoothstep(0.35, 0.9, h));
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      })
    );
    // Bright sunset + golden sun disc in PMREM cubemap for realistic car paint & glass reflections
    const envSun = new THREE.Mesh(
      new THREE.SphereGeometry(8, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xd99b6c })
    );
    envSun.position.set(12, 10, -35);
    const envNeonPink = new THREE.Mesh(
      new THREE.BoxGeometry(24, 2.2, 1.5),
      new THREE.MeshBasicMaterial({ color: 0x7a1c4b })
    );
    envNeonPink.position.set(-20, 9, 8);
    const envNeonCyan = new THREE.Mesh(
      new THREE.BoxGeometry(24, 2.2, 1.5),
      new THREE.MeshBasicMaterial({ color: 0x12667a })
    );
    envNeonCyan.position.set(20, 9, 12);
    const envOverheadDusk = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 22),
      new THREE.MeshBasicMaterial({ color: 0x3b214a, side: THREE.DoubleSide })
    );
    envOverheadDusk.rotation.x = Math.PI / 2;
    envOverheadDusk.position.set(0, 26, 4);
    envScene.add(envSky, envSun, envNeonPink, envNeonCyan, envOverheadDusk);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight(0x8c527a, 0x090412, 0.34);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xff6840, 0.95);
    this.sunLight.position.set(38, 11.5, -28);
    this.sunLight.target = this.sunTarget;
    this.scene.add(this.sunLight, this.sunTarget);

    if (!this.isPhone) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 4;
      this.sunLight.shadow.camera.far = 85;
      const d = 12;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.02;

      // Procedural dynamic lighting: headlight, crimson brake light, streetlamp spot, neon, & billboard reflections on dark wet asphalt
      this.carHeadlight = new THREE.SpotLight(0xfff2d2, 125, 58, Math.PI * 0.23, 0.9, 1.25);
      this.carHeadlight.target = this.carHeadlightTarget;
      this.carHeadlight.castShadow = true;
      this.carHeadlight.shadow.mapSize.set(512, 512);
      this.carHeadlight.shadow.camera.near = 0.8;
      this.carHeadlight.shadow.camera.far = 42;
      this.carHeadlight.shadow.bias = -0.0006;
      this.carHeadlight.shadow.normalBias = 0.02;

      this.carHeadlightR = new THREE.SpotLight(0xfff2d2, 95, 56, Math.PI * 0.19, 0.88, 1.15);
      this.carHeadlightR.target = this.carHeadlightTargetR;
      this.carHeadlightR.visible = true;
      this.carBrakeLight = new THREE.PointLight(0x800000, 1.0, 18, 1.75);
      this.carNeonLight = new THREE.PointLight(0x00f0ff, 7.5, 20, 1.45);

      this.streetLampSpot = new THREE.SpotLight(0xffb662, 48, 28, Math.PI * 0.36, 0.75, 1.45);
      this.streetLampSpot.target = this.streetLampTarget;
      this.streetLampSpot.castShadow = true;
      this.streetLampSpot.shadow.mapSize.set(512, 512);
      this.streetLampSpot.shadow.camera.near = 0.6;
      this.streetLampSpot.shadow.camera.far = 20;
      this.streetLampSpot.shadow.bias = -0.0005;
      this.streetLampSpot.shadow.normalBias = 0.02;

      this.boardPoolLight = new THREE.SpotLight(0x00f0ff, 34, 30, Math.PI * 0.36, 0.78, 1.35);
      this.boardPoolLight.target = this.boardPoolTarget;
      this.boardPoolLight.castShadow = true;
      this.boardPoolLight.shadow.mapSize.set(512, 512);
      this.boardPoolLight.shadow.camera.near = 1.0;
      this.boardPoolLight.shadow.camera.far = 28;
      this.boardPoolLight.shadow.bias = -0.0005;
      this.boardPoolLight.shadow.normalBias = 0.02;

      this.scene.add(
        this.carHeadlight,
        this.carHeadlightTarget,
        this.carBrakeLight,
        this.carNeonLight,
        this.streetLampSpot,
        this.streetLampTarget,
        this.boardPoolLight,
        this.boardPoolTarget
      );
    }
  }

  private downscaleTexture(tex: THREE.Texture, maxDim = 552) {
    const img = tex.image as { width?: number; height?: number } | undefined;
    if (!img || !img.width || !img.height) return;
    if (img.width <= maxDim && img.height <= maxDim) return;
    const scale = maxDim / Math.max(img.width, img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    tex.image = c;
    tex.needsUpdate = true;
  }

  private configureTex<T extends THREE.Texture>(tex: T, rx: number, ry: number): T {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = this.maxAniso;
    if (this.isPhone) {
      if (tex.image) {
        this.downscaleTexture(tex, 512);
      } else {
        const origOnUpdate = tex.onUpdate;
        tex.onUpdate = function (t) {
          if ((t as THREE.Texture).image) {
            const im = (t as THREE.Texture).image as { width?: number; height?: number };
            if (im.width && im.height && (im.width > 512 || im.height > 512)) {
              const s = 512 / Math.max(im.width, im.height);
              const c = document.createElement('canvas');
              c.width = Math.max(1, Math.round(im.width * s));
              c.height = Math.max(1, Math.round(im.height * s));
              c.getContext('2d')?.drawImage(im as CanvasImageSource, 0, 0, c.width, c.height);
              (t as THREE.Texture).image = c;
            }
          }
          origOnUpdate?.call(this, t);
        };
      }
    }
    return tex;
  }

  private createTerrainPBR(
    baseHex: string,
    accentHex: string,
    rx: number,
    ry: number
  ): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 512;
    b.height = 512;
    const bctx = b.getContext('2d')!;

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 18000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const sz = 1 + Math.random() * 3.5;
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = 0.06 + Math.random() * 0.16;
      ctx.fillRect(x, y, sz, sz);

      const bv = 90 + Math.floor(Math.random() * 90);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.globalAlpha = 0.35;
      bctx.fillRect(x, y, sz, sz);
    }
    ctx.globalAlpha = 1;
    bctx.globalAlpha = 1;

    return {
      map: this.configureTex(new THREE.CanvasTexture(c), rx, ry),
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), rx, ry),
    };
  }

  private createOceanPBR(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 512;
    b.height = 512;
    const bctx = b.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#0f3d56');
    grad.addColorStop(0.35, '#092845');
    grad.addColorStop(1, '#06182c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    bctx.fillStyle = '#707070';
    bctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 650; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const w = 18 + Math.random() * 48;
      ctx.fillStyle = Math.random() > 0.3 ? 'rgba(56, 189, 248, 0.08)' : 'rgba(255, 160, 100, 0.07)';
      ctx.fillRect(x, y, w, 2);

      const bv = 130 + Math.floor(Math.random() * 95);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.globalAlpha = 0.4;
      bctx.fillRect(x, y, w, 3);
    }
    bctx.globalAlpha = 1;

    return {
      map: this.configureTex(new THREE.CanvasTexture(c), 12, 24),
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 12, 24),
    };
  }

  private createAsphaltPBR(): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 512;
    b.height = 512;
    const bctx = b.getContext('2d')!;

    const r = document.createElement('canvas');
    r.width = 512;
    r.height = 512;
    const rctx = r.getContext('2d')!;

    ctx.fillStyle = '#1d1b24';
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 512, 512);
    rctx.fillStyle = '#707070';
    rctx.fillRect(0, 0, 512, 512);

    // Fine aggregate stone grain (optimized for fast startup on low-end devices)
    for (let i = 0; i < 12000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 18 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
      ctx.fillRect(x, y, 2, 2);

      const bv = 95 + Math.floor(Math.random() * 80);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }

    // Polished tire wear tracks (lower roughness = glossier reflections)
    const tracks = [90, 170, 300, 380];
    tracks.forEach((tx) => {
      ctx.fillStyle = 'rgba(10, 10, 14, 0.34)';
      ctx.fillRect(tx, 0, 38, 512);
      rctx.fillStyle = '#383838';
      rctx.fillRect(tx, 0, 38, 512);
    });

    // Crisp white edge lines
    ctx.fillStyle = 'rgba(163, 164, 165, 0.75)';
    ctx.fillRect(14, 0, 7, 512);
    ctx.fillRect(491, 0, 7, 512);

    // Double yellow center divider
    ctx.fillStyle = '#866707b0';
    ctx.fillRect(248, 0, 6, 512);
    ctx.fillRect(259, 0, 6, 512);

    return {
      map: this.configureTex(new THREE.CanvasTexture(c), 1, 55),
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1, 55),
      roughnessMap: this.configureTex(new THREE.CanvasTexture(r), 1, 55),
    };
  }

  private createSidewalkPBR(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 512;
    b.height = 512;
    const bctx = b.getContext('2d')!;

    // Dark mortar joints
    ctx.fillStyle = '#231f2c';
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#181818';
    bctx.fillRect(0, 0, 512, 512);

    // Interlocking staggered pavers (8 rows x 4 cols) with varied stone tones & bevels
    const rows = 8;
    const cols = 4;
    const bw = 512 / cols;
    const bh = 512 / rows;
    const gap = 5;
    const paverPalette = ['#6b6475', '#5e5868', '#756a78', '#685b66', '#585262', '#7a6c75'];

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (bw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const x = col * bw + offset + gap * 0.5;
        const y = r * bh + gap * 0.5;
        const w = bw - gap;
        const h = bh - gap;

        ctx.fillStyle = paverPalette[(r * 3 + col + 4) % paverPalette.length];
        ctx.fillRect(x, y, w, h);

        // Interlock notch teeth on left/right edges for classic I-shape paver silhouette
        const notchW = 8;
        const notchH = h * 0.42;
        ctx.fillRect(x - notchW * 0.5, y + (h - notchH) * 0.5, notchW, notchH);

        // Raised rough paver height in bump map
        const bv = 165 + ((r * 17 + col * 31) % 45);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      }
    }

    // Coarse stone grit across the pavers for rough tactile finish
    for (let i = 0; i < 14000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const light = Math.random() > 0.5;
      ctx.fillStyle = light ? 'rgba(220,210,230,0.12)' : 'rgba(15,10,22,0.18)';
      ctx.fillRect(x, y, 2, 2);
      bctx.fillStyle = light ? 'rgba(245,245,245,0.22)' : 'rgba(40,40,40,0.25)';
      bctx.fillRect(x, y, 2, 2);
    }

    const map = this.configureTex(new THREE.CanvasTexture(c), 1.5, 4.0);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1.5, 4.0),
    };
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  private sharedDraco: DRACOLoader | null = null;

  private getSharedDraco(): DRACOLoader {
    if (!this.sharedDraco) {
      const draco = new DRACOLoader();
      draco.setDecoderPath('/draco/');
      draco.setWorkerLimit(1);
      this.sharedDraco = draco;
    }
    return this.sharedDraco;
  }

  private applyBuildingVertexAO(geom: THREE.BufferGeometry, height: number, minAO = 0.28): THREE.BufferGeometry {
    const pos = geom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const halfH = Math.max(0.01, height * 0.5);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = THREE.MathUtils.clamp((y + halfH) / Math.max(0.01, height), 0, 1);
      // Ground-contact AO gradient over lower 38% + subtle top-cornice crease
      const groundAO = THREE.MathUtils.lerp(minAO, 1.0, Math.pow(Math.min(1, t / 0.38), 0.72));
      const topCrease = t > 0.94 ? 0.88 : 1.0;
      const ao = groundAO * topCrease;
      // Slight cool twilight shadow tint in occluded lower vertices
      colors[i * 3] = ao * THREE.MathUtils.lerp(0.88, 1.0, t);
      colors[i * 3 + 1] = ao * THREE.MathUtils.lerp(0.86, 1.0, t);
      colors[i * 3 + 2] = Math.min(1.0, ao * THREE.MathUtils.lerp(1.08, 1.0, t));
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geom;
  }

  private buildSkyAndOcean() {
    // Cinematic GTA 6 Golden-Hour Sky Shader with soft sunset clouds & atmospheric sun glow
    const skyGeo = new THREE.SphereGeometry(760, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x0b051d) },
        midColor: { value: new THREE.Color(0x5b1b66) },
        horizonColor: { value: new THREE.Color(0xff7e5f) },
        sunDir: { value: new THREE.Vector3(0.03, 0.07, -1.0).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vWorldPos = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = max(dir.y, 0.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
          col = mix(col, topColor, smoothstep(0.22, 0.72, h));

          // Sun disc + atmospheric corona
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.68, 0.38) * pow(sunDot, 12.0) * 0.45;
          col += vec3(1.0, 0.92, 0.75) * smoothstep(0.996, 0.9985, sunDot) * 1.1;

          // Soft procedural sunset clouds
          if (dir.y > 0.03) {
            vec2 uv = dir.xz / (dir.y + 0.18) * 1.6;
            float c = noise(uv * 2.2) * 0.6 + noise(uv * 4.8) * 0.4;
            float cloudMask = smoothstep(0.52, 0.82, c) * smoothstep(0.03, 0.22, dir.y);
            vec3 cloudCol = mix(vec3(0.35, 0.12, 0.42), vec3(1.0, 0.65, 0.45), pow(sunDot, 2.0) * 0.8 + 0.2);
            col = mix(col, cloudCol, cloudMask * 0.55);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.frustumCulled = false;
    this.scene.add(sky);

    const texLoader = new THREE.TextureLoader();

    // Real web grass terrain texture with coarse blade bump relief & matte roughness
    const grassTex = this.configureTex(texLoader.load('/textures/grass.jpg'), 160, 160);
    grassTex.colorSpace = THREE.SRGBColorSpace;
    const grassBump = this.configureTex(texLoader.load('/textures/grass.jpg'), 160, 160);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshStandardMaterial({
        map: grassTex,
        bumpMap: grassBump,
        bumpScale: 0.32,
        color: 0x5d7854,
        roughness: 1.98,
        metalness: 0.0,
        envMapIntensity: 0.25,
      })
    );
    ground.receiveShadow = true;
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0.0, -360);
    this.scene.add(ground);

    // 3D wispy alpha-cutout grass-blade clusters along roadside edges in a single InstancedMesh
    const tuftCanvas = document.createElement('canvas');
    tuftCanvas.width = 128;
    tuftCanvas.height = 128;
    const gctx = tuftCanvas.getContext('2d')!;
    gctx.clearRect(0, 0, 128, 128);
    for (let b = 0; b < 14; b++) {
      const bx = 20 + (b / 13) * 88;
      const tipX = bx + (Math.random() - 0.5) * 38;
      const tipY = 18 + Math.random() * 44;
      const bw = 3 + Math.random() * 3;
      const grad = gctx.createLinearGradient(bx, 128, tipX, tipY);
      grad.addColorStop(0, '#2a4224');
      grad.addColorStop(1, '#5d7e4a');
      gctx.fillStyle = grad;
      gctx.beginPath();
      gctx.moveTo(bx - bw, 128);
      gctx.quadraticCurveTo((bx + tipX) * 0.5, 84, tipX, tipY);
      gctx.quadraticCurveTo((bx + tipX) * 0.5 + 2, 86, bx + bw, 128);
      gctx.closePath();
      gctx.fill();
    }
    const tuftTex = new THREE.CanvasTexture(tuftCanvas);
    tuftTex.colorSpace = THREE.SRGBColorSpace;

    const p1 = new THREE.PlaneGeometry(0.95, 0.52);
    p1.translate(0, 0.26, 0);
    const tuftGeo = p1;
    const tuftMat = new THREE.MeshStandardMaterial({
      map: tuftTex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.95,
      metalness: 0.0,
    });
    const tuftCount = 320;
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tuftCount; i++) {
      const t = 0.03 + (Math.floor(i / 2) / (tuftCount / 2)) * 0.92;
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      const side = (Math.floor(i / 2) % 2 === 0) ? -1 : 1;
      const dist = side === -1 ? 9.6 + (Math.floor(i / 2) % 7) * 1.1 : 9.6 + (Math.floor(i / 2) % 4) * 0.85;
      dummy.position.copy(p).addScaledVector(right, side * dist);
      dummy.position.y = 0.0;
      // Cross two planes per cluster (0° and 90°) so grass looks full from every angle
      dummy.rotation.set(0, ((i % 2) * Math.PI) / 2 + (Math.floor(i / 2) % 5) * 0.4, 0);
      const s = 0.8 + (Math.floor(i / 2) % 4) * 0.22;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
    }
    tufts.instanceMatrix.needsUpdate = true;
    this.scene.add(tufts);

    // Ocean starts at x = +38 (368 - 330) so sand & beach props stay 100% on dry land!
    const oceanPBR = this.createOceanPBR();
    this.oceanMap = oceanPBR.map;
    this.oceanBump = this.configureTex(texLoader.load('/textures/waternormals.jpg'), 30, 56);
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(660, 1400),
      new THREE.MeshStandardMaterial({
        map: this.oceanMap,
        color: 0x2679b5,
        normalMap: this.oceanBump,
        normalScale: new THREE.Vector2(1.5, 1.5),
        roughness: 0.08,
        metalness: 0.9,
        envMapIntensity: 1.45,
      })
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(368, 0.01, -360);
    this.scene.add(ocean);

    // Dry beach sand strip from x = +14 to x = +40 with wind-rippled bump relief
    const sandTex = this.configureTex(texLoader.load('/textures/sand.jpg'), 3, 95);
    sandTex.colorSpace = THREE.SRGBColorSpace;
    const sandBump = this.configureTex(texLoader.load('/textures/sand.jpg'), 3, 95);
    const sand = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 1400),
      new THREE.MeshStandardMaterial({
        map: sandTex,
        bumpMap: sandBump,
        bumpScale: 0.28,
        color: 0xe6c8a2,
        roughness: 0.97,
        metalness: 0.0,
        envMapIntensity: 0.28,
      })
    );
    sand.receiveShadow = true;
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(27, 0.02, -360);
    this.scene.add(sand);

    // Scenic Waterfront Finale Plaza at the end of the highway (z = -420)
    const endPt = this.roadCurve.getPointAt(1.0);
    const plaza = new THREE.Group();
    plaza.position.copy(endPt);

    const plazaTexLoader = new THREE.TextureLoader();
    const plazaAsphalt = this.configureTex(plazaTexLoader.load('/textures/highway-asphalt.jpg'), 5, 5);
    plazaAsphalt.colorSpace = THREE.SRGBColorSpace;
    const plazaAsphaltNm = this.configureTex(plazaTexLoader.load('/textures/asphalt-nm.jpg'), 5, 5);

    const plazaPad = new THREE.Mesh(
      new THREE.CylinderGeometry(19.5, 19.5, 0.06, 36),
      new THREE.MeshStandardMaterial({
        map: plazaAsphalt,
        normalMap: plazaAsphaltNm,
        normalScale: new THREE.Vector2(1.4, 1.4),
        color: 0x282832,
        roughness: 0.14,
        metalness: 0.1,
        envMapIntensity: 0.95,
      })
    );
    plazaPad.receiveShadow = true;
    plazaPad.position.y = 0.025;
    plaza.add(plazaPad);

    // Painted VIP parking-bay lines at the player's final stopping spot (replaces flat cyan/pink rings)
    const finalCarPt = this.roadCurve.getPointAt(this.PLAYER_MAX_T);
    const bayMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.44,
      metalness: 0.05,
      envMapIntensity: 1.1,
    });
    const baySideGeo = new THREE.PlaneGeometry(0.14, 5.4);
    [-1.75, 1.75].forEach((bx) => {
      const line = new THREE.Mesh(baySideGeo, bayMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(finalCarPt.x + bx, 0.062, finalCarPt.z);
      line.receiveShadow = true;
      this.scene.add(line);
    });
    const bayFront = new THREE.Mesh(new THREE.PlaneGeometry(3.64, 0.16), bayMat);
    bayFront.rotation.x = -Math.PI / 2;
    bayFront.position.set(finalCarPt.x, 0.062, finalCarPt.z - 2.7);
    bayFront.receiveShadow = true;
    this.scene.add(bayFront);

    // Warm overhead spotlight & pink/cyan car-meet accent lights reflecting off the wet plaza asphalt
    if (!this.isPhone) {
      const plazaWarmLight = new THREE.PointLight(0xffcf96, 10.5, 28, 1.5);
      plazaWarmLight.position.set(finalCarPt.x, 6.2, finalCarPt.z + 1.0);
      const plazaStageLight = new THREE.PointLight(0xff2e93, 7.5, 24, 1.6);
      plazaStageLight.position.set(10.5, 4.5, -4.5);
      const plazaBoothLight = new THREE.PointLight(0x00f0ff, 7.5, 24, 1.6);
      plazaBoothLight.position.set(-10.5, 4.5, -4.5);
      this.scene.add(plazaWarmLight, plazaStageLight, plazaBoothLight);

      // Lucia waiting for Jason right beside the center spotlight in the plaza
      const luciaSpot = new THREE.Group();
      this.luciaBasePos.set(finalCarPt.x + 2.8, 0.06, finalCarPt.z - 1.2);
      luciaSpot.position.copy(this.luciaBasePos);
      luciaSpot.lookAt(finalCarPt.x, 0.06, finalCarPt.z + 4);
      this.luciaBaseRotY = luciaSpot.rotation.y;
      this.luciaSpot = luciaSpot;
      this.scene.add(luciaSpot);

      const tagCanvas = document.createElement('canvas');
      tagCanvas.width = 256;
      tagCanvas.height = 64;
      const tctx = tagCanvas.getContext('2d')!;
      tctx.fillStyle = 'rgba(10, 5, 22, 0.85)';
      tctx.fillRect(16, 8, 224, 48);
      tctx.strokeStyle = '#ff2e93';
      tctx.lineWidth = 4;
      tctx.strokeRect(16, 8, 224, 48);
      tctx.fillStyle = '#ffffff';
      tctx.font = 'bold 28px monospace';
      tctx.textAlign = 'center';
      tctx.fillText('LUCIA ♥', 128, 42);
      const tagTex = new THREE.CanvasTexture(tagCanvas);
      const tagSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, transparent: true }));
      tagSprite.position.set(0, 2.25, 0);
      tagSprite.scale.set(1.6, 0.4, 1);
      luciaSpot.add(tagSprite);

      this.loadLuciaFn = (gltf) => {
        const luciaModel = gltf.scene;
        const box = new THREE.Box3().setFromObject(luciaModel);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = 1.72 / Math.max(0.01, size.y);
        luciaModel.scale.setScalar(scale);

        const scaledBox = new THREE.Box3().setFromObject(luciaModel);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);
        luciaModel.position.set(-center.x, -scaledBox.min.y, -center.z);
        this.luciaModel = luciaModel;
        luciaSpot.add(luciaModel);

        // Soft fill light on Lucia so her outfit and face are clearly lit in the plaza
        const luciaFill = new THREE.PointLight(0xffe6d4, 3.4, 9, 1.5);
        luciaFill.position.set(0.3, 2.1, 1.6);
        luciaSpot.add(luciaFill);

        // Fix glTF default metallicFactor=1.0 on cloth/skin and prevent skinned-mesh frustum culling
        luciaModel.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh) {
            m.frustumCulled = false;
            m.castShadow = true;
            m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mt of mats) {
              const std = mt as THREE.MeshStandardMaterial;
              if (!std || !('metalness' in std)) continue;
              const mName = (std.name || '').toLowerCase();
              const isEyelashOrHair = mName.includes('eyelash') || mName.includes('hair');
              // Hide separate innerwear meshes so they never clip through outer clothes
              if (mName.includes('bra') || mName.includes('panties')) {
                m.visible = false;
                continue;
              }
              if (mName.includes('tanktop')) {
                std.map = null;
                std.color.setHex(0xd81b60); // Solid Vice coral-pink top
                std.polygonOffset = true;
                std.polygonOffsetFactor = -2;
                std.polygonOffsetUnits = -2;
              } else if (mName.includes('shorts')) {
                std.map = null;
                std.color.setHex(0x1b2d4f); // Solid dark denim shorts
                std.polygonOffset = true;
                std.polygonOffsetFactor = -2;
                std.polygonOffsetUnits = -2;
              } else if (mName.includes('bandana')) {
                std.map = null;
                std.color.setHex(0x00bcd4);
              } else if (mName.includes('shoe')) {
                std.color.setHex(0xe8e8ee);
              }
              if (!mName.includes('earring') && !mName.includes('weapon')) {
                std.metalness = 0.04;
                std.roughness = isEyelashOrHair ? 0.65 : 0.72;
              }
              std.side = THREE.DoubleSide;
              std.envMapIntensity = 1.1;
              if (!isEyelashOrHair) {
                std.transparent = false;
                std.opacity = 1.0;
                std.depthWrite = true;
              }
              std.needsUpdate = true;
            }
          }
          const n = obj.name.toLowerCase();
          if (!this.luciaBones.head && (n.includes('head') || n.includes('neck'))) {
            this.luciaBones.head = { bone: obj, rest: obj.quaternion.clone() };
          } else if (!this.luciaBones.spine && (n.includes('spine2') || n.includes('spine1') || n.includes('spine'))) {
            this.luciaBones.spine = { bone: obj, rest: obj.quaternion.clone() };
          }
        });

        const idleClip =
          gltf.animations.find((a) => a.name.toLowerCase().includes('idle')) || gltf.animations[0];
        if (idleClip) {
          this.luciaMixer = new THREE.AnimationMixer(luciaModel);
          const action = this.luciaMixer.clipAction(idleClip);
          action.timeScale = idleClip.name.toLowerCase().includes('idle') ? 1.0 : 0.65;
          action.play();
        }
      };
    }

    // Overhead Finale Gantry Archway at the plaza entrance (z = +14, well before the parking stall)
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x161026, metalness: 0.8, roughness: 0.3 });
    const gL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9.8, 0.8), gantryMat);
    gL.position.set(-9.5, 4.9, 14);
    const gR = gL.clone();
    gR.position.x = 9.5;
    const gTop = new THREE.Mesh(new THREE.BoxGeometry(20.2, 3.2, 0.9), gantryMat);
    gTop.position.set(0, 8.5, 14);

    const neonBar = new THREE.Mesh(
      new THREE.BoxGeometry(20.2, 0.22, 1.05),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, toneMapped: false })
    );
    neonBar.position.set(0, 6.82, 14);

    // Textured concrete seawall & promenade pillars along the waterfront edge
    const wallTex = this.configureTex(plazaTexLoader.load('/textures/stucco.jpg'), 8, 1);
    wallTex.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(30, 1.1, 0.8),
      new THREE.MeshStandardMaterial({
        map: wallTex,
        bumpMap: wallTex,
        bumpScale: 0.14,
        color: 0x483f5c,
        roughness: 0.95,
      })
    );
    wall.position.set(0, 0.55, -17.5);
    const wallNeon = new THREE.Mesh(
      new THREE.BoxGeometry(30.2, 0.14, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xff2e93, toneMapped: false })
    );
    wallNeon.position.set(0, 1.15, -17.5);

    [-12, -6, 0, 6, 12].forEach((px) => {
      const pCol = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 1.65, 0.95),
        new THREE.MeshStandardMaterial({ map: wallTex, color: 0x5c5173, roughness: 0.82 })
      );
      pCol.position.set(px, 0.82, -17.5);
      const pGlow = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.16, 0.45),
        new THREE.MeshBasicMaterial({ color: 0x00f0ff, toneMapped: false })
      );
      pGlow.position.set(px, 1.72, -17.5);
      plaza.add(pCol, pGlow);
    });

    // Gantry overhead sign banners mounted cleanly in front & back of the gantry backing beam
    const gSignTex = this.createSignTexture('TECHFIESTA 26-27', 'LEONIDA WATERFRONT FINALE', '#00f0ff');
    const gSignMat = new THREE.MeshBasicMaterial({ map: gSignTex, toneMapped: false });
    const gSign = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 2.8), gSignMat);
    gSign.position.set(0, 8.5, 14.52);
    const gSignBack = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 2.8), gSignMat);
    gSignBack.position.set(0, 8.5, 13.48);
    gSignBack.rotation.y = Math.PI;
    plaza.add(gSignBack);

    // Check-in / Stage Booth on the left side of the plaza
    const booth = new THREE.Group();
    booth.position.set(-11.2, 0, -4.5);
    booth.rotation.y = 0.48;
    const boothBase = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 3.6, 3.2),
      new THREE.MeshStandardMaterial({ map: wallTex, color: 0x261a3d, metalness: 0.35, roughness: 0.65 })
    );
    boothBase.position.y = 1.8;
    const boothScreenTex = this.createSignTexture('JOIN THE HEIST', 'REGISTRATION DESK • FREE ENTRY', '#ff47a0ff');
    const boothScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(5.8, 2.6),
      new THREE.MeshBasicMaterial({ map: boothScreenTex, toneMapped: false })
    );
    boothScreen.position.set(0, 2.0, 1.62);
    booth.add(boothBase, boothScreen);

    // VIP Car-Meet Stage Pavilion on the right side to balance the plaza
    const stage = new THREE.Group();
    stage.position.set(11.4, 0, -4.2);
    stage.rotation.y = -0.52;
    const stageDeck = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.55, 3.8),
      new THREE.MeshStandardMaterial({ map: wallTex, color: 0x241938, roughness: 0.7 })
    );
    stageDeck.position.y = 0.28;
    const stageBack = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 3.6, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x160f28, metalness: 0.6, roughness: 0.35 })
    );
    stageBack.position.set(0, 2.35, -1.4);
    const stageScreenTex = this.createSignTexture('LEONIDA VIP MEET', 'TECHFIESTA FINALE • SHREE DEVI', '#00f0ff');
    const stageScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 2.8),
      new THREE.MeshBasicMaterial({ map: stageScreenTex, toneMapped: false })
    );
    stageScreen.position.set(0, 2.4, -1.06);
    stage.add(stageDeck, stageBack, stageScreen);
    plaza.add(stage);

    // Ring the plaza with realistic feathered palm trees & glowing bollards
    const pBarkPBR = this.createPalmBarkPBR();
    const pTrunkMat = new THREE.MeshStandardMaterial({
      map: pBarkPBR.map,
      bumpMap: pBarkPBR.bumpMap,
      bumpScale: 1.28,
      roughness: 1.95,
    });
    const pFrondTex = this.createPalmFrondTexture();
    const pLeafMat = new THREE.MeshStandardMaterial({
      map: pFrondTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.78,
    });
    const pTrunkGeo = new THREE.CylinderGeometry(0.11, 0.24, 6.2, 8);
    const pFrondGeo = new THREE.PlaneGeometry(1.55, 3.2, 1, 5);
    pFrondGeo.translate(0, 1.6, 0);
    const pfPos = pFrondGeo.attributes.position;
    for (let k = 0; k < pfPos.count; k++) {
      const fy = pfPos.getY(k);
      const frac = fy / 3.2;
      pfPos.setZ(k, frac * frac * 1.05);
    }
    pFrondGeo.computeVertexNormals();

    const bollardGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.0, 8);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0x1f1930, roughness: 0.4 });
    const bollardCapMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff, toneMapped: false });

    for (let a = 0; a < 10; a++) {
      const ang = (a / 10) * Math.PI * 2;
      if (Math.cos(ang) > -0.25 && Math.sin(ang) > 0.4) continue; // Keep entrance open
      const px = Math.cos(ang) * 16.8;
      const pz = Math.sin(ang) * 16.8;

      const bollard = new THREE.Mesh(bollardGeo, bollardMat);
      bollard.position.set(px, 0.5, pz);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.26), bollardCapMat);
      cap.position.set(px, 1.05, pz);
      plaza.add(bollard, cap);

      if (a % 2 === 0) {
        const palm = new THREE.Group();
        palm.position.set(px * 1.08, 0, pz * 1.08);
        const tr = new THREE.Mesh(pTrunkGeo, pTrunkMat);
        tr.position.y = 3.1;
        palm.add(tr);
        for (let f = 0; f < 7; f++) {
          const fh = new THREE.Group();
          fh.position.set(0, 6.05, 0);
          fh.rotation.y = (f / 7) * Math.PI * 2;
          const fr = new THREE.Mesh(pFrondGeo, pLeafMat);
          fr.rotation.x = 0.72 + (f % 2) * 0.2;
          fh.add(fr);
          palm.add(fh);
        }
        plaza.add(palm);
      }
    }

    // Create 3 show-car slots in the plaza (skipped on phones in lite mode)
    if (!this.isPhone) {
      const showCarPositions: [number, number, number][] = [
        [-4.2, -5.2, 0.5],
        [6.2, -4.0, -0.65],
        [-3.4, -12.0, 0.25],
      ];
      showCarPositions.forEach(([sx, sz, srot]) => {
        const slot = new THREE.Group();
        slot.position.set(sx, 0.05, sz);
        slot.rotation.y = srot;
        plaza.add(slot);
        this.plazaShowCars.push(slot);
      });
    }

    // Bay water, wooden pier, glowing Leonida Wheel, & downtown skyline beyond the seawall
    const bayWater = new THREE.Mesh(
      new THREE.PlaneGeometry(360, 340),
      ocean.material as THREE.Material
    );
    bayWater.rotation.x = -Math.PI / 2;
    bayWater.position.set(0, 0.016, -188);
    plaza.add(bayWater);

    const pierDeckTex = this.configureTex(plazaTexLoader.load('/textures/wood-deck.jpg'), 1, 10);
    pierDeckTex.colorSpace = THREE.SRGBColorSpace;
    const pier = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.35, 42),
      new THREE.MeshStandardMaterial({ map: pierDeckTex, roughness: 0.72 })
    );
    pier.position.set(0, 0.45, -39);
    plaza.add(pier);

    const pierLampMat = new THREE.MeshBasicMaterial({ color: 0xffd29d, toneMapped: false });
    const pierPostGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6);
    for (let pz = -22; pz >= -56; pz -= 8) {
      [-1.85, 1.85].forEach((px) => {
        const pp = new THREE.Mesh(pierPostGeo, bollardMat);
        pp.position.set(px, 1.55, pz);
        const pl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), pierLampMat);
        pl.position.set(px, 2.7, pz);
        plaza.add(pp, pl);
      });
    }

    // Glowing waterfront Ferris Wheel at the end of the pier
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(16, 15.5, -62);
    wheelGroup.rotation.y = -0.35;
    const wheelRim = new THREE.Mesh(
      new THREE.TorusGeometry(13, 0.28, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0xff2e93, toneMapped: false })
    );
    const wheelInner = new THREE.Mesh(
      new THREE.TorusGeometry(9.2, 0.16, 6, 32),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, toneMapped: false })
    );
    const wheelLegGeo = new THREE.CylinderGeometry(0.25, 0.4, 17, 6);
    const legL = new THREE.Mesh(wheelLegGeo, bollardMat);
    legL.position.set(-4.2, -7.8, 0);
    legL.rotation.z = -0.25;
    const legR = legL.clone();
    legR.position.x = 4.2;
    legR.rotation.z = 0.25;
    wheelGroup.add(wheelRim, wheelInner, legL, legR);
    plaza.add(wheelGroup);

    // Distant illuminated Vice City skyline across the bay
    const skyBldgCyan = this.createBuildingPBR('#ffffffff');
    const skyBldgPink = this.createBuildingPBR('#feffb0ff');
    for (let s = 0; s < 14; s++) {
      const bx = -105 + s * 16 + ((s % 3) - 1) * 3;
      const bz = -130 - (s % 4) * 16;
      const bh = 26 + ((s * 17) % 44);
      const bw = 9 + (s % 4) * 3;
      const sb = s % 2 === 0 ? skyBldgCyan : skyBldgPink;
      const tower = new THREE.Mesh(
        this.applyBuildingVertexAO(new THREE.BoxGeometry(bw, bh, bw), bh, 0.26),
        new THREE.MeshStandardMaterial({
          map: sb.map,
          emissiveMap: sb.emissiveMap,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 1.3,
          roughness: 0.5,
          vertexColors: true,
        })
      );
      tower.position.set(bx, bh / 2 - 0.5, bz);
      const roofLight = new THREE.Mesh(
        new THREE.BoxGeometry(bw * 0.72, 0.4, bw * 0.72),
        new THREE.MeshBasicMaterial({ color: s % 2 === 0 ? 0x00f0ff : 0xff2e93, toneMapped: false })
      );
      roofLight.position.set(bx, bh - 0.2, bz);
      plaza.add(tower, roofLight);
    }

    // Lit Harborfront District on the left side of the parking plaza (x = -24..-54, z = -28..+24)
    const leftDistrictSpecs = [
      { x: -27, z: -18, w: 12, d: 14, h: 17, accent: '#ff2e93', mat: skyBldgPink, wallTint: 0xffe4ef },
      { x: -30, z: 2, w: 13, d: 15, h: 21, accent: '#00f0ff', mat: skyBldgCyan, wallTint: 0xe2fbff },
      { x: -28, z: 20, w: 11, d: 12, h: 14, accent: '#ffb347', mat: skyBldgPink, wallTint: 0xfff0dc },
      { x: -45, z: -22, w: 14, d: 16, h: 24, accent: '#00f0ff', mat: skyBldgCyan, wallTint: 0xdef6ff },
      { x: -47, z: -2, w: 15, d: 16, h: 27, accent: '#ff2e93', mat: skyBldgPink, wallTint: 0xffdff0 },
      { x: -44, z: 18, w: 13, d: 14, h: 19, accent: '#00f0ff', mat: skyBldgCyan, wallTint: 0xe6f8ff },
    ];
    for (let i = 0; i < leftDistrictSpecs.length; i++) {
      const b = leftDistrictSpecs[i];
      const bMat = new THREE.MeshStandardMaterial({
        ...b.mat,
        color: b.wallTint,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.1,
        roughness: 0.55,
        metalness: 0.15,
        vertexColors: true,
      });
      const bMesh = new THREE.Mesh(this.applyBuildingVertexAO(new THREE.BoxGeometry(b.w, b.h, b.d), b.h, 0.26), bMat);
      bMesh.position.set(b.x, b.h * 0.5, b.z);
      bMesh.castShadow = false;
      bMesh.receiveShadow = true;

      // Pastel stucco podium base
      const podium = new THREE.Mesh(
        this.applyBuildingVertexAO(new THREE.BoxGeometry(b.w + 0.8, 3.6, b.d + 0.8), 3.6, 0.32),
        new THREE.MeshStandardMaterial({
          map: wallTex,
          color: b.wallTint,
          roughness: 0.72,
          metalness: 0.08,
          vertexColors: true,
        })
      );
      podium.position.set(b.x, 1.8, b.z);
      podium.receiveShadow = true;

      // Neon cornice trim facing the plaza (+X)
      const neonColor = i % 2 === 0 ? 0xff2e93 : 0x00f0ff;
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.28, b.d + 0.3),
        new THREE.MeshBasicMaterial({ color: neonColor, toneMapped: false })
      );
      trim.position.set(b.x + b.w * 0.5 + 0.14, 3.7, b.z);

      const roofTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.32, b.d + 0.2),
        new THREE.MeshBasicMaterial({ color: neonColor, toneMapped: false })
      );
      roofTrim.position.set(b.x + b.w * 0.5 + 0.14, b.h - 0.35, b.z);

      plaza.add(bMesh, podium, trim, roofTrim);
    }

    // Lit "LEONIDA AFTERPARTY" marquee on the central left hotel facing the plaza
    const afterpartyTex = this.createSignTexture('LEONIDA AFTERPARTY', 'OCEAN DRIVE LOUNGE', '#ff2e93');
    const afterpartySign = new THREE.Mesh(
      new THREE.PlaneGeometry(9.5, 3.2),
      new THREE.MeshBasicMaterial({ map: afterpartyTex, toneMapped: false })
    );
    afterpartySign.position.set(-23.1, 6.2, 2);
    afterpartySign.rotation.y = Math.PI * 0.5;
    plaza.add(afterpartySign);

    // Warm street light + pink/cyan neon spill illuminating the left harborfront (desktop only)
    if (!this.isPhone) {
      const leftWarmLight = new THREE.PointLight(0xffb35c, 8.5, 32, 1.5);
      leftWarmLight.position.set(-19, 6.5, 2);
      const leftPinkLight = new THREE.PointLight(0xff2e93, 6.0, 28, 1.5);
      leftPinkLight.position.set(-21, 5.5, -16);
      const leftCyanLight = new THREE.PointLight(0x00f0ff, 6.0, 28, 1.5);
      leftCyanLight.position.set(-21, 5.5, 19);
      plaza.add(leftWarmLight, leftPinkLight, leftCyanLight);
    }

    plaza.add(gL, gR, gTop, neonBar, gSign, wall, wallNeon, booth);
    this.scene.add(plaza);
    this.cullableObjects.push({ obj: plaza, z: finalCarPt.z });
  }

  private buildRoadAndSidewalks() {
    const segments = this.isPhone ? 150 : 380;
    const roadHalfWidth = 5.8;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const swPositions: number[] = [];
    const swUvs: number[] = [];
    const swIndices: number[] = [];

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = this.roadCurve.getPointAt(t);
      const tangent = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();

      const leftPt = p.clone().addScaledVector(right, -roadHalfWidth);
      const rightPt = p.clone().addScaledVector(right, roadHalfWidth);

      positions.push(leftPt.x, 0.01, leftPt.z);
      positions.push(rightPt.x, 0.01, rightPt.z);
      uvs.push(0, t * 55);
      uvs.push(1, t * 55);

      // Solid 3D sidewalk + inner & outer vertical curbs (zero gaps!)
      const swLIn = p.clone().addScaledVector(right, -roadHalfWidth);
      const swLOut = p.clone().addScaledVector(right, -(roadHalfWidth + 3.2));
      const swRIn = p.clone().addScaledVector(right, roadHalfWidth);
      const swROut = p.clone().addScaledVector(right, roadHalfWidth + 3.2);

      swPositions.push(
        swLOut.x, 0.0, swLOut.z,   // 0: left outer bottom
        swLOut.x, 0.16, swLOut.z,  // 1: left outer top
        swLIn.x, 0.16, swLIn.z,    // 2: left inner top
        swLIn.x, 0.0, swLIn.z,     // 3: left inner bottom
        swRIn.x, 0.0, swRIn.z,     // 4: right inner bottom
        swRIn.x, 0.16, swRIn.z,    // 5: right inner top
        swROut.x, 0.16, swROut.z,  // 6: right outer top
        swROut.x, 0.0, swROut.z    // 7: right outer bottom
      );
      swUvs.push(
        0, t * 55, 0.2, t * 55, 0.8, t * 55, 1, t * 55,
        0, t * 55, 0.2, t * 55, 0.8, t * 55, 1, t * 55
      );

      if (i < segments) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        indices.push(a, b, c, b, d, c);

        const s = i * 8;
        const ns = (i + 1) * 8;
        // Left outer wall, top, inner curb
        swIndices.push(s, s + 1, ns, s + 1, ns + 1, ns);
        swIndices.push(s + 1, s + 2, ns + 1, s + 2, ns + 2, ns + 1);
        swIndices.push(s + 2, s + 3, ns + 2, s + 3, ns + 3, ns + 2);
        // Right inner curb, top, outer wall
        swIndices.push(s + 4, s + 5, ns + 4, s + 5, ns + 5, ns + 4);
        swIndices.push(s + 5, s + 6, ns + 5, s + 6, ns + 6, ns + 5);
        swIndices.push(s + 6, s + 7, ns + 6, s + 7, ns + 7, ns + 6);
      }
    }

    const texLoader = new THREE.TextureLoader();
    // uvs already tile 55x along the curve, so 2.2x repeat gives ~7m per asphalt tile instead of mipmapping smooth
    const asphaltDiff = this.configureTex(texLoader.load('/textures/highway-asphalt.jpg'), 2.2, 2.2);
    asphaltDiff.colorSpace = THREE.SRGBColorSpace;
    const asphaltNm = this.configureTex(texLoader.load('/textures/asphalt-nm.jpg'), 2.2, 2.2);

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const roadMesh = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({
        map: asphaltDiff,
        normalMap: asphaltNm,
        normalScale: new THREE.Vector2(2.6, 2.6),
        color: 0x262630,
        roughness: 0.24,
        metalness: 0.18,
        envMapIntensity: 1.35,
      })
    );
    roadMesh.receiveShadow = true;
    roadMesh.position.y = 0.015;
    this.scene.add(roadMesh);

    // Weathered, rough road-paint PBR textures (white dashes/crosswalks/edges + yellow center line)
    const createPaintPBR = (hex: string, rx: number, ry: number) => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      const b = document.createElement('canvas');
      b.width = 128;
      b.height = 128;
      const bctx = b.getContext('2d')!;

      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, 128, 128);
      bctx.fillStyle = '#a0a0a0';
      bctx.fillRect(0, 0, 128, 128);

      // Asphalt grit & chipped tire-wear specks bleeding through the paint
      for (let i = 0; i < 1600; i++) {
        const px = Math.random() * 128;
        const py = Math.random() * 128;
        const chip = Math.random() > 0.72;
        ctx.fillStyle = chip ? 'rgba(32, 32, 42, 0.55)' : 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(px, py, chip ? 3 : 2, chip ? 4 : 2);
        bctx.fillStyle = chip ? '#303030' : '#e8e8e8';
        bctx.fillRect(px, py, 2, 2);
      }
      const map = this.configureTex(new THREE.CanvasTexture(c), rx, ry);
      map.colorSpace = THREE.SRGBColorSpace;
      const bumpMap = this.configureTex(new THREE.CanvasTexture(b), rx, ry);
      return { map, bumpMap };
    };

    const whiteDashPBR = createPaintPBR('#cbd5e1', 1, 2);
    const yellowLinePBR = createPaintPBR('#ca8a04', 85, 1);
    const whiteEdgePBR = createPaintPBR('#cbd5e1', 85, 1);

    // Painted white dashed lane markings & zebra crosswalks along the highway
    const dashGeo = new THREE.PlaneGeometry(0.18, 2.6);
    const dashMat = new THREE.MeshStandardMaterial({
      map: whiteDashPBR.map,
      bumpMap: whiteDashPBR.bumpMap,
      bumpScale: 0.12,
      roughness: 0.44,
      metalness: 0.05,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0.9,
    });
    for (let i = 4; i < 156; i += 2) {
      const t = i / 160;
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      const yaw = Math.atan2(tan.x, tan.z);
      [-2.75, 2.75].forEach((laneOff) => {
        const dash = new THREE.Mesh(dashGeo, dashMat);
        dash.position.copy(p).addScaledVector(right, laneOff);
        dash.position.y = 0.028;
        dash.rotation.set(-Math.PI / 2, 0, yaw);
        dash.receiveShadow = true;
        this.scene.add(dash);
      });
    }

    const crosswalkGeo = new THREE.PlaneGeometry(0.55, 2.4);
    const crosswalkMat = new THREE.MeshStandardMaterial({
      map: whiteDashPBR.map,
      bumpMap: whiteDashPBR.bumpMap,
      bumpScale: 0.12,
      roughness: 0.46,
      metalness: 0.05,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0.88,
    });
    [0.18, 0.36, 0.54, 0.72, 0.88].forEach((ct) => {
      const p = this.roadCurve.getPointAt(ct);
      const tan = this.roadCurve.getTangentAt(ct).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      const yaw = Math.atan2(tan.x, tan.z);
      for (let s = -4.2; s <= 4.2; s += 1.2) {
        if (Math.abs(s) < 0.7) continue;
        const stripe = new THREE.Mesh(crosswalkGeo, crosswalkMat);
        stripe.position.copy(p).addScaledVector(right, s);
        stripe.position.y = 0.029;
        stripe.rotation.set(-Math.PI / 2, 0, yaw);
        stripe.receiveShadow = true;
        this.scene.add(stripe);
      }
    });

    // Textured, rain-damp double-yellow center divider + white shoulder edge lines stopping cleanly at the plaza entrance (0.935)
    const centerLinePts: THREE.Vector3[] = [];
    const leftEdgePts: THREE.Vector3[] = [];
    const rightEdgePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 150; i++) {
      const t = (i / 150) * 0.935;
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      centerLinePts.push(new THREE.Vector3(p.x, 0.032, p.z));
      leftEdgePts.push(p.clone().addScaledVector(right, -5.35).setY(0.032));
      rightEdgePts.push(p.clone().addScaledVector(right, 5.35).setY(0.032));
    }
    const centerTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(centerLinePts), 160, 0.08, 4, false),
      new THREE.MeshStandardMaterial({
        map: yellowLinePBR.map,
        bumpMap: yellowLinePBR.bumpMap,
        bumpScale: 0.002,
        roughness: 0.42,
        metalness: 0.05,
        envMapIntensity: 1.05,
      })
    );
    centerTube.receiveShadow = true;
    const edgeMat = new THREE.MeshStandardMaterial({
      map: whiteEdgePBR.map,
      bumpMap: whiteEdgePBR.bumpMap,
      bumpScale: 0.02,
      roughness: 0.44,
      metalness: 0.05,
      envMapIntensity: 1.15,
    });
    const leftEdgeTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftEdgePts), 160, 0.07, 4, false),
      edgeMat
    );
    leftEdgeTube.receiveShadow = true;
    const rightEdgeTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightEdgePts), 160, 0.07, 4, false),
      edgeMat
    );
    rightEdgeTube.receiveShadow = true;
    this.scene.add(centerTube, leftEdgeTube, rightEdgeTube);

    const swPBR = this.createSidewalkPBR();
    const swGeo = new THREE.BufferGeometry();
    swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swPositions, 3));
    swGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swUvs, 2));
    swGeo.setIndex(swIndices);
    swGeo.computeVertexNormals();
    const swMesh = new THREE.Mesh(
      swGeo,
      new THREE.MeshStandardMaterial({
        map: swPBR.map,
        bumpMap: swPBR.bumpMap,
        bumpScale: 0.02,
        color: 0x746d82,
        roughness: 0.15,
        metalness: 0.08,
        envMapIntensity: 1.45,
      })
    );
    swMesh.receiveShadow = true;
    this.scene.add(swMesh);
  }

  private createBuildingPBR(accentHex: string): {
    map: THREE.CanvasTexture;
    emissiveMap: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const e = document.createElement('canvas');
    e.width = 256;
    e.height = 512;
    const ectx = e.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 256;
    b.height = 512;
    const bctx = b.getContext('2d')!;

    const r = document.createElement('canvas');
    r.width = 256;
    r.height = 512;
    const rctx = r.getContext('2d')!;

    // Architectural concrete facade + horizontal floor spandrels
    ctx.fillStyle = '#241e33';
    ctx.fillRect(0, 0, 256, 512);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, 256, 512);
    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(0, 0, 256, 512);
    rctx.fillStyle = '#dedede';
    rctx.fillRect(0, 0, 256, 512);

    // Subtle concrete surface grit
    for (let i = 0; i < 4500; i++) {
      const gx = Math.random() * 256;
      const gy = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(gx, gy, 2, 2);
      bctx.fillStyle = Math.random() > 0.5 ? 'rgba(240,240,240,0.18)' : 'rgba(90,90,90,0.18)';
      bctx.fillRect(gx, gy, 2, 2);
    }

    for (let y = 14; y < 498; y += 26) {
      // Concrete floor ledge
      ctx.fillStyle = '#342c47';
      ctx.fillRect(0, y - 4, 256, 3);
      bctx.fillStyle = '#f0f0f0';
      bctx.fillRect(0, y - 4, 256, 3);

      for (let x = 12; x < 244; x += 28) {
        rctx.fillStyle = '#222222'; // Glossy window glass
        rctx.fillRect(x, y, 18, 16);
        bctx.fillStyle = '#383838'; // Recessed window pane
        bctx.fillRect(x, y, 18, 16);

        const lit = Math.random();
        if (lit > 0.24) {
          const winCol = lit > 0.86 ? accentHex : lit > 0.56 ? '#ffd7a8' : '#ffe8c8';
          const alpha = 0.65 + Math.random() * 0.35;
          ctx.fillStyle = winCol;
          ctx.globalAlpha = alpha;
          ctx.fillRect(x, y, 18, 16);
          ectx.fillStyle = winCol;
          ectx.globalAlpha = alpha * 0.85;
          ectx.fillRect(x, y, 18, 16);
        } else {
          ctx.fillStyle = '#0b1324';
          ctx.globalAlpha = 0.92;
          ctx.fillRect(x, y, 18, 16);
        }
      }
    }
    ctx.globalAlpha = 1;
    ectx.globalAlpha = 1;

    const map = this.configureTex(new THREE.CanvasTexture(c), 1, 1);
    map.colorSpace = THREE.SRGBColorSpace;
    const emissiveMap = this.configureTex(new THREE.CanvasTexture(e), 1, 1);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      emissiveMap,
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1, 1),
      roughnessMap: this.configureTex(new THREE.CanvasTexture(r), 1, 1),
    };
  }

  private createPalmBarkPBR(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 256;
    b.height = 512;
    const bctx = b.getContext('2d')!;

    ctx.fillStyle = '#4e372b';
    ctx.fillRect(0, 0, 256, 512);
    bctx.fillStyle = '#909090';
    bctx.fillRect(0, 0, 256, 512);

    // Fibrous horizontal palm leaf-scar rings
    for (let y = 0; y < 512; y += 22) {
      ctx.fillStyle = 'rgba(28, 17, 12, 0.72)';
      ctx.fillRect(0, y, 256, 6);
      ctx.fillStyle = 'rgba(116, 86, 66, 0.45)';
      ctx.fillRect(0, y + 6, 256, 5);

      bctx.fillStyle = '#262626';
      bctx.fillRect(0, y, 256, 6);
      bctx.fillStyle = '#e0e0e0';
      bctx.fillRect(0, y + 6, 256, 6);
    }

    for (let i = 0; i < 4500; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(95,68,52,0.28)' : 'rgba(24,14,10,0.32)';
      ctx.fillRect(x, y, 2, 7);
      bctx.fillStyle = Math.random() > 0.5 ? 'rgba(235,235,235,0.25)' : 'rgba(35,35,35,0.25)';
      bctx.fillRect(x, y, 2, 7);
    }

    const map = this.configureTex(new THREE.CanvasTexture(c), 1, 5);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1, 5),
    };
  }

  private createPalmFrondTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 512);

    // Central woody rib
    const ribGrad = ctx.createLinearGradient(0, 512, 0, 0);
    ribGrad.addColorStop(0, '#5a4b2a');
    ribGrad.addColorStop(0.3, '#3c6e2f');
    ribGrad.addColorStop(1, '#265324');
    ctx.fillStyle = ribGrad;
    ctx.beginPath();
    ctx.moveTo(123, 512);
    ctx.lineTo(133, 512);
    ctx.lineTo(129, 8);
    ctx.lineTo(127, 8);
    ctx.closePath();
    ctx.fill();

    // Feathered pairs of palm leaflets along the frond
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      const y = 490 - t * 470;
      const span = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96) * 116 + 14;
      const droop = 18 + t * 22;

      [-1, 1].forEach((side) => {
        ctx.fillStyle = i % 3 === 0 ? '#2b6a38' : i % 3 === 1 ? '#1f532c' : '#3a7a3e';
        ctx.beginPath();
        ctx.moveTo(128, y);
        ctx.quadraticCurveTo(128 + side * span * 0.55, y - 14, 128 + side * span, y - droop);
        ctx.quadraticCurveTo(128 + side * span * 0.52, y - 2, 128, y + 7);
        ctx.closePath();
        ctx.fill();
      });
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createMetalPolePBR(): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d')!;

    const b = document.createElement('canvas');
    b.width = 128;
    b.height = 256;
    const bctx = b.getContext('2d')!;

    const r = document.createElement('canvas');
    r.width = 128;
    r.height = 256;
    const rctx = r.getContext('2d')!;

    ctx.fillStyle = '#313344';
    ctx.fillRect(0, 0, 128, 256);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 128, 256);
    rctx.fillStyle = '#707070';
    rctx.fillRect(0, 0, 128, 256);

    // Vertical cast-iron fluting & brushed steel grain
    for (let x = 0; x < 128; x += 8) {
      ctx.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(10,12,20,0.18)';
      ctx.fillRect(x, 0, 4, 256);
      bctx.fillStyle = x % 16 === 0 ? '#b8b8b8' : '#4a4a4a';
      bctx.fillRect(x, 0, 4, 256);
    }

    // Horizontal collar bands & weathered patina
    for (let y = 24; y < 256; y += 64) {
      ctx.fillStyle = '#202230';
      ctx.fillRect(0, y, 128, 6);
      bctx.fillStyle = '#e0e0e0';
      bctx.fillRect(0, y, 128, 6);
      rctx.fillStyle = '#a8a8a8';
      rctx.fillRect(0, y, 128, 6);
    }

    for (let i = 0; i < 1800; i++) {
      const px = Math.random() * 128;
      const py = Math.random() * 256;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(180,190,210,0.08)' : 'rgba(15,15,25,0.14)';
      ctx.fillRect(px, py, 1, 6);
    }

    const map = this.configureTex(new THREE.CanvasTexture(c), 1, 3);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1, 3),
      roughnessMap: this.configureTex(new THREE.CanvasTexture(r), 1, 3),
    };
  }

  private buildPalmsAndCity() {
    const barkPBR = this.createPalmBarkPBR();
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkPBR.map,
      bumpMap: barkPBR.bumpMap,
      bumpScale: 0.28,
      roughness: 0.95,
      metalness: 0.0,
    });
    const frondTex = this.createPalmFrondTexture();
    const leafMat = new THREE.MeshStandardMaterial({
      map: frondTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.02,
    });
    const polePBR = this.createMetalPolePBR();
    const poleMat = new THREE.MeshStandardMaterial({
      map: polePBR.map,
      bumpMap: polePBR.bumpMap,
      bumpScale: 0.12,
      roughnessMap: polePBR.roughnessMap,
      metalness: 0.78,
      roughness: 0.48,
    });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe0b2 });

    const texLoader = new THREE.TextureLoader();
    const brickTex = this.configureTex(texLoader.load('/textures/brick.jpg'), 2, 4);
    brickTex.colorSpace = THREE.SRGBColorSpace;
    const stuccoTex = this.configureTex(texLoader.load('/textures/stucco.jpg'), 2, 3);
    stuccoTex.colorSpace = THREE.SRGBColorSpace;
    const woodDeckTex = this.configureTex(texLoader.load('/textures/wood-deck.jpg'), 2, 2);
    woodDeckTex.colorSpace = THREE.SRGBColorSpace;
    const bldgCyan = this.createBuildingPBR('#00f0ff');
    const bldgPink = this.createBuildingPBR('#ff2e93');
    const cityPaintColors = [0xffb5d8, 0x99e6ff, 0xfde68a, 0xd8b4fe, 0xffd29d, 0x86efac];

    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.24, 6.5, 8);
    // Arched palm frond plane anchored at base (y=0 -> +3.4) and curved gently downward
    const frondGeo = new THREE.PlaneGeometry(1.65, 3.5, 1, 5);
    frondGeo.translate(0, 1.75, 0);
    const fPos = frondGeo.attributes.position;
    for (let k = 0; k < fPos.count; k++) {
      const fy = fPos.getY(k);
      const frac = fy / 3.5;
      fPos.setZ(k, frac * frac * 1.15);
    }
    frondGeo.computeVertexNormals();
    const postGeo = new THREE.CylinderGeometry(0.075, 0.11, 5.4, 8);
    const lampBaseGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.55, 8);
    const lampHoodGeo = new THREE.BoxGeometry(0.56, 0.12, 0.32);
    const armGeo = new THREE.BoxGeometry(1.5, 0.08, 0.08);
    const bulbGeo = new THREE.BoxGeometry(0.38, 0.09, 0.18);

    // Shared geometries/materials for Miami Art-Deco storefronts & beach props
    const pastelColors = [0xff85c0, 0x7dd3fc, 0xfde68a, 0xc4b5fd, 0xfdba74];
    const umbrellaPoleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6);
    const umbrellaTopGeo = new THREE.ConeGeometry(1.6, 0.65, 8);
    const towerBaseGeo = new THREE.BoxGeometry(2.6, 2.2, 2.6);
    const towerRoofGeo = new THREE.ConeGeometry(2.2, 1.1, 4);

    // Left-side roadside venues: Shop, Restaurant, Saloon, Pub
    const venueConfigs = [
      {
        kind: 'shop' as const,
        wallColor: 0x7dd3fc,
        accent: 0x00f0ff,
        awningColor: 0x0891b2,
        signMat: new THREE.MeshBasicMaterial({
          map: this.createSignTexture('VICE MART 24/7', 'OPEN ALL NIGHT · SHOP', '#00f0ff'),
          toneMapped: false,
        }),
        useBrick: false,
      },
      {
        kind: 'restaurant' as const,
        wallColor: 0xfdba74,
        accent: 0xffb347,
        awningColor: 0xc2410c,
        signMat: new THREE.MeshBasicMaterial({
          map: this.createSignTexture('LEONIDA BISTRO', 'SEAFOOD · RESTAURANT', '#ffb347'),
          toneMapped: false,
        }),
        useBrick: false,
      },
      {
        kind: 'saloon' as const,
        wallColor: 0xff85c0,
        accent: 0xff2e93,
        awningColor: 0xbe185d,
        signMat: new THREE.MeshBasicMaterial({
          map: this.createSignTexture('STARFISH SALOON', 'CUTS · LOUNGE · SALOON', '#ff2e93'),
          toneMapped: false,
        }),
        useBrick: false,
      },
      {
        kind: 'pub' as const,
        wallColor: 0x9c7b6b,
        accent: 0xff8c42,
        awningColor: 0x7c2d12,
        signMat: new THREE.MeshBasicMaterial({
          map: this.createSignTexture('ANCHOR PUB', 'CRAFT BREWS · PUB & BAR', '#ff8c42'),
          toneMapped: false,
        }),
        useBrick: true,
      },
    ];
    const venueSignGeo = new THREE.PlaneGeometry(5.6, 1.55);
    const venueAwningGeo = new THREE.BoxGeometry(7.2, 0.28, 1.8);
    const bistroTableTopGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.08, 10);
    const bistroLegGeo = new THREE.CylinderGeometry(0.06, 0.14, 0.85, 8);
    const pubBarrelGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.88, 10);
    const saloonPoleGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.45, 10);

    // Subtle bulb glare + warm ground-projected light pool on wet asphalt (no floating 3.2m sphere)
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gctx = glowCanvas.getContext('2d')!;
    const gGrad = gctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    gGrad.addColorStop(0, 'rgba(255, 232, 180, 0.78)');
    gGrad.addColorStop(0.35, 'rgba(255, 175, 95, 0.28)');
    gGrad.addColorStop(1, 'rgba(255, 130, 70, 0)');
    gctx.fillStyle = gGrad;
    gctx.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    const haloMat = new THREE.SpriteMaterial({
      map: glowTex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lampPoolGeo = new THREE.PlaneGeometry(7.2, 7.2);
    const lampPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffb35c,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Elongated additive light streak decal along wet asphalt under each streetlamp
    const streakCanvas = document.createElement('canvas');
    streakCanvas.width = 64;
    streakCanvas.height = 128;
    const sctx = streakCanvas.getContext('2d')!;
    const sGradX = sctx.createLinearGradient(0, 0, 64, 0);
    sGradX.addColorStop(0, 'rgba(255, 180, 100, 0)');
    sGradX.addColorStop(0.5, 'rgba(255, 225, 175, 0.9)');
    sGradX.addColorStop(1, 'rgba(255, 180, 100, 0)');
    sctx.fillStyle = sGradX;
    sctx.fillRect(0, 0, 64, 128);
    sctx.globalCompositeOperation = 'destination-in';
    const sGradY = sctx.createLinearGradient(0, 0, 0, 128);
    sGradY.addColorStop(0, 'rgba(0,0,0,0)');
    sGradY.addColorStop(0.5, 'rgba(0,0,0,1)');
    sGradY.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = sGradY;
    sctx.fillRect(0, 0, 64, 128);
    const streakTex = new THREE.CanvasTexture(streakCanvas);
    const lampStreakGeo = new THREE.PlaneGeometry(2.5, 15.5);
    const lampStreakMat = new THREE.MeshBasicMaterial({
      map: streakTex,
      color: 0xffbe73,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const isMobileCity = window.innerWidth < 768;
    const cityStep = isMobileCity ? 2 : 1;
    const palmRows = Math.ceil((86 - 2) / cityStep) * 2;
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmRows);
    const frondInst = new THREE.InstancedMesh(frondGeo, leafMat, palmRows * 7);
    const palmGrp = new THREE.Group();
    const palmTrunkDummy = new THREE.Object3D();
    const frondHolderDummy = new THREE.Object3D();
    const frondLeafDummy = new THREE.Object3D();
    frondHolderDummy.add(frondLeafDummy);
    palmGrp.add(palmTrunkDummy, frondHolderDummy);
    let palmIdx = 0;
    let frondIdx = 0;
    const mergedPoleGeos: THREE.BufferGeometry[] = [];
    const mergedBulbGeos: THREE.BufferGeometry[] = [];
    const mergedPoolGeos: THREE.BufferGeometry[] = [];
    const mergedStreakGeos: THREE.BufferGeometry[] = [];
    const pushMerged = (list: THREE.BufferGeometry[], srcGeo: THREE.BufferGeometry, m4: THREE.Matrix4) => {
      const g = srcGeo.clone();
      g.applyMatrix4(m4);
      list.push(g);
    };
    const lampGrp = new THREE.Group();
    const lampPartDummy = new THREE.Object3D();
    lampGrp.add(lampPartDummy);

    for (let i = 2; i < 86; i += cityStep) {
      const t = i / 88;
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();

      [-1, 1].forEach((dir) => {
        palmGrp.position.copy(p).addScaledVector(right, dir * (8.4 + Math.random() * 1.2));
        const palmScale = 0.85 + Math.random() * 0.35;
        palmGrp.scale.setScalar(palmScale);
        palmTrunkDummy.position.set(0, 3.25, 0);
        palmTrunkDummy.rotation.set(0, 0, dir * -0.09);
        palmGrp.updateMatrixWorld(true);
        trunkInst.setMatrixAt(palmIdx++, palmTrunkDummy.matrixWorld);

        for (let f = 0; f < 7; f++) {
          frondHolderDummy.position.set(dir * 0.28, 6.35, 0);
          frondHolderDummy.rotation.set(0, (f / 7) * Math.PI * 2 + (i % 3) * 0.3, 0);
          frondLeafDummy.rotation.set(0.72 + (f % 2) * 0.22, 0, 0);
          palmGrp.updateMatrixWorld(true);
          frondInst.setMatrixAt(frondIdx++, frondLeafDummy.matrixWorld);
        }

        if (i % 4 === 0) {
          lampGrp.position.copy(p).addScaledVector(right, dir * 6.3);
          lampGrp.rotation.set(0, Math.atan2(tan.x, tan.z), 0);

          lampPartDummy.position.set(0, 2.7, 0);
          lampPartDummy.rotation.set(0, 0, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedPoleGeos, postGeo, lampPartDummy.matrixWorld);

          lampPartDummy.position.set(0, 0.28, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedPoleGeos, lampBaseGeo, lampPartDummy.matrixWorld);

          lampPartDummy.position.set(dir * 0.65, 5.35, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedPoleGeos, armGeo, lampPartDummy.matrixWorld);

          lampPartDummy.position.set(dir * 1.2, 5.36, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedPoleGeos, lampHoodGeo, lampPartDummy.matrixWorld);

          lampPartDummy.position.set(dir * 1.2, 5.28, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedBulbGeos, bulbGeo, lampPartDummy.matrixWorld);
          if (!this.isPhone) {
            const bulbWorldPos = new THREE.Vector3();
            lampPartDummy.getWorldPosition(bulbWorldPos);
            const roadTargetPos = p.clone().addScaledVector(right, dir * 1.8).setY(0);
            this.lampBulbPositions.push({ pos: bulbWorldPos, target: roadTargetPos });
          }

          lampPartDummy.position.set(dir * 1.4, 0.036, 0);
          lampPartDummy.rotation.set(-Math.PI / 2, 0, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedPoolGeos, lampPoolGeo, lampPartDummy.matrixWorld);

          lampPartDummy.position.set(dir * 1.6, 0.038, 0);
          lampGrp.updateMatrixWorld(true);
          pushMerged(mergedStreakGeos, lampStreakGeo, lampPartDummy.matrixWorld);

          if (!this.isPhone) {
            const halo = new THREE.Sprite(haloMat);
            halo.position.set(dir * 1.2, 5.26, 0);
            halo.scale.set(0.95, 0.52, 1);
            lampGrp.updateMatrixWorld(true);
            halo.position.applyMatrix4(lampGrp.matrixWorld);
            this.scene.add(halo);
          }
        }

        if (!this.USE_GLB_WORLD && dir === -1) {
          const h = 26 + Math.random() * 48;
          const w = 8.0 + Math.random() * 8.5;
          const useBrick = i % 6 === 0;
          const useStucco = i % 6 === 2;
          const bTex = Math.random() > 0.5 ? bldgCyan : bldgPink;
          const paintHex = cityPaintColors[i % cityPaintColors.length];
          const bldg = new THREE.Mesh(
            this.applyBuildingVertexAO(new THREE.BoxGeometry(w, h, w), h, 0.24),
            useBrick
              ? new THREE.MeshStandardMaterial({
                map: brickTex,
                bumpMap: brickTex,
                bumpScale: 0.18,
                emissiveMap: bTex.emissiveMap,
                emissive: new THREE.Color(0xffe0b2),
                emissiveIntensity: 0.78,
                color: 0xb59a9a,
                roughness: 0.9,
                vertexColors: true,
              })
              : useStucco
                ? new THREE.MeshStandardMaterial({
                  map: stuccoTex,
                  bumpMap: stuccoTex,
                  bumpScale: 0.16,
                  emissiveMap: bTex.emissiveMap,
                  emissive: new THREE.Color(0xffe0b2),
                  emissiveIntensity: 0.74,
                  color: paintHex,
                  roughness: 0.88,
                  vertexColors: true,
                })
                : new THREE.MeshStandardMaterial({
                  map: bTex.map,
                  emissiveMap: bTex.emissiveMap,
                  emissive: new THREE.Color(0xffffff),
                  emissiveIntensity: 1.25,
                  bumpMap: bTex.bumpMap,
                  bumpScale: 0.15,
                  roughnessMap: bTex.roughnessMap,
                  metalness: 0.45,
                  vertexColors: true,
                })
          );
          bldg.position.copy(p).addScaledVector(right, -(25 + Math.random() * 18));
          bldg.position.y = h / 2 - 0.1;
          this.scene.add(bldg);
          this.cullableObjects.push({ obj: bldg, z: bldg.position.z });

          // Rooftop penthouse / neon crown for realistic skyline silhouette (merged into poleMat batch)
          if (!isMobileCity) {
            const crownGeo = new THREE.BoxGeometry(w * 0.65, 2.4, w * 0.65);
            crownGeo.translate(bldg.position.x, h + 1.1, bldg.position.z);
            mergedPoleGeos.push(crownGeo);
          }

          // Second deeper tier of tall Vice City skyscrapers behind the first row
          if (!isMobileCity && i % 2 === 0) {
            const dh = 46 + Math.random() * 58;
            const dw = 11 + Math.random() * 8;
            const dTex = i % 4 === 0 ? bldgPink : bldgCyan;
            const deepBldg = new THREE.Mesh(
              this.applyBuildingVertexAO(new THREE.BoxGeometry(dw, dh, dw), dh, 0.22),
              new THREE.MeshStandardMaterial({
                map: dTex.map,
                emissiveMap: dTex.emissiveMap,
                emissive: new THREE.Color(0xffffff),
                emissiveIntensity: 1.3,
                bumpMap: dTex.bumpMap,
                bumpScale: 0.15,
                roughnessMap: dTex.roughnessMap,
                metalness: 0.45,
                vertexColors: true,
              })
            );
            deepBldg.position.copy(p).addScaledVector(right, -(47 + Math.random() * 28));
            deepBldg.position.y = dh / 2 - 0.2;

            const roofNeon = new THREE.Mesh(
              new THREE.BoxGeometry(dw * 0.72, 0.45, dw * 0.72),
              new THREE.MeshBasicMaterial({
                color: i % 4 === 0 ? 0xff2e93 : 0x00f0ff,
                toneMapped: false,
              })
            );
            roofNeon.position.set(deepBldg.position.x, dh - 0.25, deepBldg.position.z);
            this.scene.add(deepBldg, roofNeon);
          }
        }

        // Left-side roadside Shop, Restaurant, Saloon, and Pub venues facing the road
        if (!this.USE_GLB_WORLD && dir === -1 && i % 3 === 0) {
          const vIdx = Math.floor(i / 3) % venueConfigs.length;
          const v = venueConfigs[vIdx];
          const sh = 5.8 + (i % 3) * 1.1;

          const venue = new THREE.Group();
          venue.position.copy(p).addScaledVector(right, -15.5);
          venue.position.y = 0;
          venue.lookAt(venue.position.clone().add(right));

          const store = new THREE.Mesh(
            this.applyBuildingVertexAO(new THREE.BoxGeometry(8.2, sh, 6.5), sh, 0.32),
            new THREE.MeshStandardMaterial({
              map: v.useBrick ? brickTex : stuccoTex,
              bumpMap: v.useBrick ? brickTex : stuccoTex,
              bumpScale: 0.16,
              color: v.wallColor,
              roughness: 0.86,
              vertexColors: true,
            })
          );
          store.position.y = sh / 2;
          store.receiveShadow = true;

          // Lit storefront glass window facing the road (+Z)
          const glassBand = new THREE.Mesh(
            new THREE.BoxGeometry(6.6, 2.2, 0.18),
            new THREE.MeshStandardMaterial({
              map: bldgCyan.map,
              emissiveMap: bldgCyan.emissiveMap,
              emissive: new THREE.Color(v.kind === 'shop' ? 0xcffafe : 0xffd6a5),
              emissiveIntensity: 1.15,
              roughness: 0.18,
              metalness: 0.55,
            })
          );
          glassBand.position.set(0, 1.5, 3.26);

          // Colored street awning over the sidewalk
          const awning = new THREE.Mesh(
            venueAwningGeo,
            new THREE.MeshStandardMaterial({ color: v.awningColor, roughness: 0.65 })
          );
          awning.position.set(0, 3.05, 4.05);
          awning.rotation.x = 0.24;

          // Neon roof trim + marquee sign (Shop / Restaurant / Saloon / Pub)
          const neonTrim = new THREE.Mesh(
            new THREE.BoxGeometry(8.3, 0.22, 6.6),
            new THREE.MeshBasicMaterial({ color: v.accent, toneMapped: false })
          );
          neonTrim.position.y = sh - 0.18;

          const sign = new THREE.Mesh(venueSignGeo, v.signMat);
          sign.position.set(0, sh - 1.15, 3.36);

          venue.add(store, glassBand, awning, neonTrim, sign);

          // Venue-specific sidewalk props
          if (v.kind === 'restaurant') {
            for (const tx of [-2.1, 2.1]) {
              const tTop = new THREE.Mesh(
                bistroTableTopGeo,
                new THREE.MeshStandardMaterial({ color: 0xfff1e6, roughness: 0.5 })
              );
              tTop.position.set(tx, 0.86, 4.45);
              const tLeg = new THREE.Mesh(bistroLegGeo, poleMat);
              tLeg.position.set(tx, 0.43, 4.45);
              const uPole = new THREE.Mesh(umbrellaPoleGeo, poleMat);
              uPole.position.set(tx, 1.65, 4.45);
              const uTop = new THREE.Mesh(
                umbrellaTopGeo,
                new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.7 })
              );
              uTop.position.set(tx, 2.65, 4.45);
              venue.add(tTop, tLeg, uPole, uTop);
            }
          } else if (v.kind === 'pub') {
            for (const bx of [-2.6, 2.6]) {
              const barrel = new THREE.Mesh(
                pubBarrelGeo,
                new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.82 })
              );
              barrel.position.set(bx, 0.44, 4.15);
              venue.add(barrel);
            }
          } else if (v.kind === 'saloon') {
            const sPole = new THREE.Mesh(
              saloonPoleGeo,
              new THREE.MeshBasicMaterial({ color: 0xff2e93, toneMapped: false })
            );
            sPole.position.set(-3.45, 1.85, 3.45);
            venue.add(sPole);
          }

          this.scene.add(venue);
          this.cullableObjects.push({ obj: venue, z: venue.position.z });
        }

        // Beach umbrellas & lifeguard towers placed strictly on dry sand (world X = 21..31, well west of ocean at X = 38)
        if (dir === 1 && i % 2 === 0) {
          const umbColor = pastelColors[i % pastelColors.length];
          const umb = new THREE.Group();
          const sandX = Math.max(p.x + 12, 20 + (i % 3) * 3.0);
          umb.position.set(Math.min(33, sandX), 0.02, p.z);
          const uPole = new THREE.Mesh(umbrellaPoleGeo, poleMat);
          uPole.position.y = 1.15;
          const uTop = new THREE.Mesh(
            umbrellaTopGeo,
            new THREE.MeshStandardMaterial({ color: umbColor, roughness: 0.7 })
          );
          uTop.position.y = 2.25;
          umb.add(uPole, uTop);
          this.scene.add(umb);
        }

        if (dir === 1 && i % 12 === 0) {
          const tower = new THREE.Group();
          tower.position.set(Math.min(32, Math.max(p.x + 13, 25)), 0.02, p.z);
          const tBase = new THREE.Mesh(
            towerBaseGeo,
            new THREE.MeshStandardMaterial({
              map: stuccoTex,
              color: pastelColors[(i + 1) % pastelColors.length],
              roughness: 0.68,
            })
          );
          tBase.position.y = 2.1;
          const tRoof = new THREE.Mesh(
            towerRoofGeo,
            new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 })
          );
          tRoof.position.y = 3.7;
          tRoof.rotation.y = Math.PI / 4;
          const tPost = new THREE.Mesh(
            new THREE.BoxGeometry(2.2, 1.2, 2.2),
            new THREE.MeshStandardMaterial({ map: woodDeckTex, roughness: 0.85 })
          );
          tPost.position.y = 0.6;
          tower.add(tPost, tBase, tRoof);
          this.scene.add(tower);
        }

        // Painted seashore boardwalk cafes & pastel oceanfront Art-Deco resorts
        if (dir === 1 && i % 9 === 0) {
          const resort = new THREE.Group();
          const beachX = Math.min(31.5, Math.max(p.x + 14.5, 25.5));
          resort.position.set(beachX, 0.02, p.z);
          const resortColor = cityPaintColors[(i + 2) % cityPaintColors.length];
          const isHotel = i % 18 === 0;
          const rh = isHotel ? 8.5 + (i % 3) * 2.2 : 3.8;
          const rw = isHotel ? 6.8 : 5.2;
          const rd = isHotel ? 9.5 : 6.4;

          const deck = new THREE.Mesh(
            new THREE.BoxGeometry(rw + 1.4, 0.35, rd + 1.4),
            new THREE.MeshStandardMaterial({ map: woodDeckTex, roughness: 0.82 })
          );
          deck.position.y = 0.17;

          const body = new THREE.Mesh(
            this.applyBuildingVertexAO(new THREE.BoxGeometry(rw, rh, rd), rh, 0.32),
            new THREE.MeshStandardMaterial({
              map: stuccoTex,
              bumpMap: stuccoTex,
              bumpScale: 0.14,
              color: resortColor,
              roughness: 0.86,
              vertexColors: true,
            })
          );
          body.position.y = 0.35 + rh / 2;

          const winBand = new THREE.Mesh(
            new THREE.BoxGeometry(rw + 0.12, isHotel ? 3.2 : 1.4, rd * 0.74),
            new THREE.MeshStandardMaterial({
              map: bldgPink.map,
              emissiveMap: bldgPink.emissiveMap,
              emissive: new THREE.Color(0xffe0b2),
              emissiveIntensity: 1.05,
              roughness: 0.22,
              metalness: 0.55,
            })
          );
          winBand.position.y = isHotel ? rh * 0.56 : 2.1;

          const roofTrim = new THREE.Mesh(
            new THREE.BoxGeometry(rw + 0.4, 0.28, rd + 0.4),
            new THREE.MeshBasicMaterial({ color: pastelColors[(i + 3) % pastelColors.length] })
          );
          roofTrim.position.y = 0.35 + rh;

          resort.add(deck, body, winBand, roofTrim);
          this.scene.add(resort);
          this.cullableObjects.push({ obj: resort, z: resort.position.z });
        }
      });
    }

    trunkInst.count = palmIdx;
    frondInst.count = frondIdx;
    trunkInst.instanceMatrix.needsUpdate = true;
    frondInst.instanceMatrix.needsUpdate = true;
    this.scene.add(trunkInst, frondInst);

    if (mergedPoleGeos.length) {
      const mPole = mergeGeometries(mergedPoleGeos, false);
      if (mPole) this.scene.add(new THREE.Mesh(mPole, poleMat));
    }
    if (mergedBulbGeos.length) {
      const mBulb = mergeGeometries(mergedBulbGeos, false);
      if (mBulb) this.scene.add(new THREE.Mesh(mBulb, bulbMat));
    }
    if (mergedPoolGeos.length) {
      const mPool = mergeGeometries(mergedPoolGeos, false);
      if (mPool) this.scene.add(new THREE.Mesh(mPool, lampPoolMat));
    }
    if (mergedStreakGeos.length) {
      const mStreak = mergeGeometries(mergedStreakGeos, false);
      if (mStreak) this.scene.add(new THREE.Mesh(mStreak, lampStreakMat));
    }
  }

  private createCarMesh(
    paintHex: number,
    variant: 'bmw-m3' | 'mustang' | 'ferrari' | 'porsche'
  ): {
    root: THREE.Group;
    wheels: THREE.Mesh[];
    frontPivots: THREE.Group[];
    taillights: THREE.Mesh[];
  } {
    const root = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const frontPivots: THREE.Group[] = [];
    const taillights: THREE.Mesh[] = [];

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 5.1),
      new THREE.MeshBasicMaterial({
        map: this.createContactShadowTexture(),
        transparent: true,
        depthWrite: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);

    // Sculpted side profile tailored per car brand
    const shape = new THREE.Shape();
    if (variant === 'ferrari') {
      // Low mid-engine exotic wedge
      shape.moveTo(-2.28, 0.18);
      shape.lineTo(-2.15, 0.44);
      shape.lineTo(-1.05, 0.64);
      shape.lineTo(-0.35, 1.02);
      shape.lineTo(0.65, 1.02);
      shape.lineTo(1.85, 0.78);
      shape.lineTo(2.26, 0.72);
      shape.lineTo(2.28, 0.2);
    } else if (variant === 'mustang') {
      // Muscular long-hood fastback
      shape.moveTo(-2.28, 0.22);
      shape.lineTo(-2.2, 0.62);
      shape.lineTo(-0.92, 0.8);
      shape.lineTo(-0.22, 1.15);
      shape.lineTo(0.82, 1.15);
      shape.lineTo(1.92, 0.86);
      shape.lineTo(2.24, 0.82);
      shape.lineTo(2.26, 0.24);
    } else if (variant === 'porsche') {
      // Classic sloped 911 silhouette
      shape.moveTo(-2.2, 0.2);
      shape.lineTo(-2.08, 0.5);
      shape.lineTo(-1.05, 0.68);
      shape.lineTo(-0.3, 1.12);
      shape.lineTo(0.55, 1.12);
      shape.lineTo(1.85, 0.78);
      shape.lineTo(2.2, 0.72);
      shape.lineTo(2.22, 0.22);
    } else {
      // BMW M3 aggressive sports coupe/sedan
      shape.moveTo(-2.26, 0.2);
      shape.lineTo(-2.18, 0.58);
      shape.lineTo(-0.98, 0.78);
      shape.lineTo(-0.28, 1.16);
      shape.lineTo(0.84, 1.16);
      shape.lineTo(1.78, 0.86);
      shape.lineTo(2.22, 0.82);
      shape.lineTo(2.25, 0.23);
    }
    shape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      steps: 1,
      depth: 1.94,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    bodyGeo.translate(0, 0, -0.97);
    bodyGeo.rotateY(-Math.PI / 2);

    const paintMat = new THREE.MeshStandardMaterial({
      color: paintHex,
      metalness: 0.85,
      roughness: 0.16,
    });
    const chassis = new THREE.Mesh(bodyGeo, paintMat);
    root.add(chassis);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x050814,
      metalness: 0.92,
      roughness: 0.06,
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.34, 1.66), glassMat);
    canopy.position.set(0, 0.99, 0.16);
    root.add(canopy);

    const darkTrim = new THREE.MeshStandardMaterial({ color: 0x0b0b10, metalness: 0.6, roughness: 0.4 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, metalness: 0.9, roughness: 0.2 });

    // Brand-specific front grille, stripes, and taillights
    if (variant === 'bmw-m3') {
      // Iconic BMW M3 twin kidney grille
      const kidneyL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.08), darkTrim);
      kidneyL.position.set(-0.24, 0.42, -2.25);
      const kidneyR = kidneyL.clone();
      kidneyR.position.x = 0.24;
      root.add(kidneyL, kidneyR);

      // M carbon roof + hood power bulge
      const carbonRoof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.04, 1.15), darkTrim);
      carbonRoof.position.set(0, 1.24, 0.28);
      const bulge = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.05, 1.05), paintMat);
      bulge.position.set(0, 0.78, -1.42);
      root.add(carbonRoof, bulge);

      // M side mirrors & rear carbon lip spoiler
      const mirrorGeo = new THREE.BoxGeometry(0.24, 0.1, 0.14);
      const mL = new THREE.Mesh(mirrorGeo, darkTrim);
      mL.position.set(-1.08, 0.86, -0.42);
      const mR = mL.clone();
      mR.position.x = 1.08;
      const lip = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 0.2), darkTrim);
      lip.position.set(0, 0.94, 2.16);
      root.add(mL, mR, lip);

      // Quad M exhaust tips
      const pipeGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10);
      pipeGeo.rotateX(Math.PI / 2);
      [-0.64, -0.48, 0.48, 0.64].forEach((px) => {
        const pipe = new THREE.Mesh(pipeGeo, chromeMat);
        pipe.position.set(px, 0.28, 2.26);
        root.add(pipe);
      });

      // BMW L-shaped LED taillights + 3rd center high-mount brake light
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1a35 });
      const tL = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.11, 0.07), tailMat);
      tL.position.set(-0.62, 0.7, 2.25);
      const tR = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.11, 0.07), tailMat);
      tR.position.set(0.62, 0.7, 2.25);
      const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.06), tailMat);
      thirdBrake.position.set(0, 1.13, 0.98);
      taillights.push(tL, tR, thirdBrake);
      root.add(tL, tR, thirdBrake);

      // BMW Angel-Eye twin headlights
      const headMat = new THREE.MeshBasicMaterial({ color: 0xe8fcff });
      const hL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.08), headMat);
      hL.position.set(-0.7, 0.54, -2.23);
      const hR = hL.clone();
      hR.position.x = 0.7;
      root.add(hL, hR);
    } else if (variant === 'mustang') {
      // Mustang wide grille + dual white racing stripes
      const grille = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 0.08), darkTrim);
      grille.position.set(0, 0.42, -2.25);
      const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 4.35), stripeMat);
      s1.position.set(-0.2, 0.85, 0);
      const s2 = s1.clone();
      s2.position.x = 0.2;
      root.add(grille, s1, s2);

      // Iconic Mustang tri-bar vertical taillights (3 bars per side)
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
      [-0.78, -0.62, -0.46, 0.46, 0.62, 0.78].forEach((tx) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.07), tailMat);
        bar.position.set(tx, 0.68, 2.25);
        taillights.push(bar);
        root.add(bar);
      });

      const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3d6 });
      const hL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.08), headMat);
      hL.position.set(-0.72, 0.56, -2.23);
      const hR = hL.clone();
      hR.position.x = 0.72;
      root.add(hL, hR);
    } else if (variant === 'ferrari') {
      // Ferrari side air intakes + glass rear engine bay
      const intakeL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.75), darkTrim);
      intakeL.position.set(-1.02, 0.52, 0.45);
      const intakeR = intakeL.clone();
      intakeR.position.x = 1.02;
      const engineGlass = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 1.0), glassMat);
      engineGlass.position.set(0, 0.86, 1.25);
      root.add(intakeL, intakeR, engineGlass);

      // Iconic Ferrari twin round/ring taillights
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1e38 });
      [-0.78, -0.48, 0.48, 0.78].forEach((tx) => {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 12), tailMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(tx, 0.62, 2.26);
        taillights.push(ring);
        root.add(ring);
      });

      const headMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const hL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.14), headMat);
      hL.position.set(-0.72, 0.46, -2.18);
      const hR = hL.clone();
      hR.position.x = 0.72;
      root.add(hL, hR);
    } else {
      // Porsche 911 full-width lightbar
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.08, 0.06), tailMat);
      bar.position.set(0, 0.66, 2.22);
      taillights.push(bar);
      root.add(bar);

      const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8e7 });
      const hL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.12), headMat);
      hL.position.set(-0.7, 0.5, -2.12);
      const hR = hL.clone();
      hR.position.x = 0.7;
      root.add(hL, hR);
    }

    const tireGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.28, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x101015, roughness: 0.78 });
    const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.29, 12);
    hubGeo.rotateZ(Math.PI / 2);
    const hubMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, metalness: 0.92, roughness: 0.18 });

    const wheelCoords: [number, number, number, boolean][] = [
      [-1.02, 0.37, -1.34, true],
      [1.02, 0.37, -1.34, true],
      [-1.02, 0.37, 1.36, false],
      [1.02, 0.37, 1.36, false],
    ];

    wheelCoords.forEach(([x, y, z, isFront]) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      const hub = new THREE.Mesh(hubGeo, hubMat);
      tire.add(hub);
      pivot.add(tire);
      root.add(pivot);
      wheels.push(tire);
      if (isFront) frontPivots.push(pivot);
    });

    return { root, wheels, frontPivots, taillights };
  }

  private getCarMeshesBox(root: THREE.Object3D): THREE.Box3 {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        if (!m.visible) return;
        const mName = m.name.toLowerCase();
        if (
          mName.includes('shadow') ||
          mName.includes('floor') ||
          mName.includes('ground') ||
          mName.includes('plane')
        ) {
          m.visible = false;
          return;
        }
        tmp.setFromObject(m, true);
        const s = new THREE.Vector3();
        tmp.getSize(s);
        // Ignore stray huge studio floor planes if any exist inside a GLB
        if (s.y < 0.08 && (s.x > 6 || s.z > 6)) {
          m.visible = false;
          return;
        }
        // Ignore tiny stray empties/sub-meshes that can skew vertical bounds
        if (s.x < 0.06 && s.y < 0.06 && s.z < 0.06) {
          return;
        }
        box.union(tmp);
      }
    });
    if (box.isEmpty()) {
      box.setFromObject(root);
    }
    return box;
  }

  private applyTransparentGlass(carObj: THREE.Object3D, trackPlayerBrakes = false) {
    const isMobilePerf = window.innerWidth < 768;
    const glassMat = isMobilePerf
      ? new THREE.MeshStandardMaterial({
        color: 0x0a1420,
        metalness: 0.15,
        roughness: 0.08,
        transparent: true,
        opacity: 0.42,
        envMapIntensity: 1.25,
        depthWrite: false,
      })
      : new THREE.MeshPhysicalMaterial({
        color: 0x0a1420,
        metalness: 0.08,
        roughness: 0.04,
        clearcoat: 0.9,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.4,
        envMapIntensity: 1.35,
        reflectivity: 0.95,
        depthWrite: false,
      });

    const toWetBodyMat = (mat: THREE.Material, isTire: boolean, isMattePart: boolean): THREE.Material => {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std || !('color' in std)) return mat;
      if (isTire) {
        const damp = std.clone();
        damp.roughness = Math.min(damp.roughness ?? 0.8, 0.55);
        damp.envMapIntensity = 0.85;
        return damp;
      }
      if (isMattePart) {
        const matte = std.clone();
        matte.roughness = Math.max(matte.roughness ?? 0.65, 0.55);
        matte.envMapIntensity = 0.8;
        return matte;
      }
      if (isMobilePerf) {
        const fast = std.clone();
        fast.roughness = Math.min(fast.roughness ?? 0.35, 0.22);
        fast.envMapIntensity = 1.15;
        return fast;
      }
      const phys = new THREE.MeshPhysicalMaterial({
        name: std.name,
        color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
        map: std.map ?? null,
        normalMap: std.normalMap ?? null,
        roughnessMap: std.roughnessMap ?? null,
        metalnessMap: std.metalnessMap ?? null,
        aoMap: std.aoMap ?? null,
        emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
        emissiveMap: std.emissiveMap ?? null,
        emissiveIntensity: std.emissiveIntensity ?? 1.0,
        metalness: std.metalness ?? 0.45,
        roughness: Math.min(std.roughness ?? 0.35, 0.22),
        clearcoat: 0.9,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.15,
        reflectivity: 0.92,
        side: std.side,
        transparent: std.transparent,
        opacity: std.opacity,
      });
      return phys;
    };

    carObj.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const m = child as THREE.Mesh;
      m.frustumCulled = false;
      const origMat = m.material as THREE.MeshStandardMaterial;
      const matName = (origMat?.name ?? '').toLowerCase();
      const meshName = m.name.toLowerCase();
      const full = `${meshName} ${matName}`;

      const isBodyOrInterior =
        meshName === 'body' ||
        full.includes('body_color') ||
        full.includes('paint') ||
        full.includes('leather');
      const isRedColor =
        !isBodyOrInterior &&
        origMat &&
        'color' in origMat &&
        origMat.color &&
        origMat.color.r > 0.45 &&
        origMat.color.g < 0.25 &&
        origMat.color.b < 0.25;
      const isBrakeLight =
        isRedColor ||
        full.includes('red_glass') ||
        full.includes('taillight') ||
        full.includes('brake') ||
        full.includes('rear_light') ||
        full.includes('stop');

      if (isBrakeLight) {
        const brakeMat = new THREE.MeshPhysicalMaterial({
          color: 0x5c000c,
          emissive: new THREE.Color(0xff0a1c),
          emissiveIntensity: 1.35,
          roughness: 0.08,
          metalness: 0.1,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.5,
        });
        m.material = brakeMat;
        m.castShadow = false;
        if (trackPlayerBrakes) {
          this.taillights.push(m);
        }
        return;
      }

      const isFrontLight =
        !full.includes('interior') &&
        !full.includes('red') &&
        !full.includes('tail') &&
        !full.includes('brake') &&
        (full.includes('headlight') ||
          full.includes('head_light') ||
          full.includes('front_light') ||
          full.includes('projector') ||
          full.includes('far') ||
          full.includes('light_glass') ||
          meshName === 'lights' ||
          meshName === 'leds' ||
          full.includes('turn_signal'));
      if (isFrontLight) {
        const isDrl = meshName === 'leds' || full.includes('turn_signal');
        if (trackPlayerBrakes) {
          m.material = new THREE.MeshStandardMaterial({
            color: 0x1e222b,
            emissive: new THREE.Color(isDrl ? 0xffe4a0 : 0xfff8e8),
            emissiveIntensity: 0,
            roughness: 0.14,
            metalness: 0.15,
          });
          this.playerHeadlights.push(m);
        } else {
          m.material = new THREE.MeshBasicMaterial({
            color: isDrl ? 0xffe4a0 : 0xfff8e8,
            toneMapped: false,
          });
        }
        m.castShadow = false;
        return;
      }

      if (
        full.includes('glass') ||
        full.includes('windshield') ||
        full.includes('windscreen') ||
        full.includes('window') ||
        full.includes('vitre')
      ) {
        m.material = glassMat;
        m.castShadow = false;
        return;
      }

      const isTire = /tire|tyre|rubber|tread/i.test(full);
      const isMattePart = /interior|leather|carpet|seat|plastic|grill|carbon|steering|wiper|brake|nuts/i.test(full);
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mt) => toWetBodyMat(mt, isTire, isMattePart));
      } else if (m.material) {
        m.material = toWetBodyMat(m.material, isTire, isMattePart);
      }
    });
  }

  private normalizeCarModel(raw: THREE.Object3D, targetLen = 4.55, flip180 = false): THREE.Group {
    const wrapper = new THREE.Group();
    const model = raw.clone(true);
    this.applyTransparentGlass(model);

    const box0 = this.getCarMeshesBox(model);
    const size0 = new THREE.Vector3();
    box0.getSize(size0);

    // If model's length is along X instead of Z, rotate 90 deg so length aligns with Z
    if (size0.x > size0.z * 1.15) {
      model.rotation.y = Math.PI / 2;
    }
    if (flip180) {
      model.rotation.y += Math.PI;
    }

    const box1 = this.getCarMeshesBox(model);
    const size1 = new THREE.Vector3();
    box1.getSize(size1);
    const scale = targetLen / Math.max(0.01, size1.z);
    model.scale.setScalar(scale);

    const box2 = this.getCarMeshesBox(model);
    const center2 = new THREE.Vector3();
    box2.getCenter(center2);

    // Prefer tire/wheel mesh bottoms when available so stray underbody/origin nodes cannot float the car
    model.updateMatrixWorld(true);
    const wheelBox = new THREE.Box3();
    const wheelTmp = new THREE.Box3();
    const wheelRe = /wheel|tire|tyre|rim/i;
    model.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry || !m.visible) return;
      const matName = Array.isArray(m.material)
        ? m.material.map((mt) => mt?.name || '').join(' ')
        : (m.material as THREE.Material | undefined)?.name || '';
      if (wheelRe.test(m.name || '') || wheelRe.test(matName)) {
        wheelTmp.setFromObject(m, true);
        if (!wheelTmp.isEmpty()) wheelBox.union(wheelTmp);
      }
    });
    const groundMinY = !wheelBox.isEmpty() ? wheelBox.min.y : box2.min.y;

    // Seat tires directly on the road surface (zero extra lift)
    model.position.set(-center2.x, -groundMinY, -center2.z);

    // Grounded contact shadow flush with the road
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.65, 4.95),
      new THREE.MeshBasicMaterial({
        map: this.createContactShadowTexture(),
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.022;

    wrapper.add(shadow, model);
    return wrapper;
  }

  private buildRealisticCar() {
    // Immediate placeholder while GLBs load
    const built = this.createCarMesh(0x162d59, 'bmw-m3');
    this.carBody.add(built.root);
    this.allWheels = built.wheels;
    this.frontWheels = built.frontPivots;
    this.taillights = built.taillights;
    this.carGroup.add(this.carBody);

    const protoCache = new Map<THREE.Object3D, THREE.Group>();
    const getNormalizedProto = (src: THREE.Object3D, targetLen: number, flip180: boolean) => {
      let cached = protoCache.get(src);
      if (!cached) {
        cached = this.normalizeCarModel(src, targetLen, flip180);
        protoCache.set(src, cached);
      }
      return cached.clone(true);
    };

    this.applySecondaryCarsFn = (ferrariGltf, lamboGltf, p900Gltf, porscheGltf) => {
      let ferrariScene: THREE.Group | null = null;
      if (ferrariGltf) {
        const model = ferrariGltf.scene;
        model.scale.setScalar(0.95);

        const playerPaint = new THREE.MeshStandardMaterial({
          name: 'body_color',
          color: 0x0c0d12,
          metalness: 0.85,
          roughness: 0.16,
          envMapIntensity: 1.3,
        });

        const realWheels: THREE.Mesh[] = [];
        model.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = window.innerWidth >= 768;
            if (m.name === 'body' || (m.material as THREE.MeshStandardMaterial)?.name === 'body') {
              m.material = playerPaint;
            }
            if (m.name.startsWith('wheel_')) {
              realWheels.push(m);
            }
          }
        });

        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(2.6, 4.8),
          new THREE.MeshBasicMaterial({
            map: this.createContactShadowTexture(),
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
          })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.022;

        this.carBody.clear();
        this.carBody.add(shadow, model);
        this.allWheels = realWheels;
        this.frontWheels = [];
        this.taillights = [];
        this.playerHeadlights = [];
        this.playerBrakeSprites = [];
        this.applyTransparentGlass(model, true);
        ferrariScene = model;
      }

      const lamboScene = lamboGltf?.scene ?? null;
      const p900Scene = p900Gltf?.scene ?? null;
      const porscheScene = porscheGltf?.scene ?? null;

      const npcColors = [0xdc2626, 0x1d4ed8, 0xfacc15, 0xe2e8f0, 0x111827, 0x10b981, 0xb91c1c, 0xf97316, 0x64748b, 0x7c3aed, 0xff2e93, 0x00f0ff, 0xf59e0b, 0x3b82f6, 0xec4899, 0x22c55e];
      this.npcCars.forEach((npc, idx) => {
        const mod = idx % 3;
        const isLambo = mod === 0 && lamboScene;
        const isP900 = mod === 1 && p900Scene;
        const src = isLambo ? lamboScene : isP900 ? p900Scene : ferrariScene;
        if (!src) return;

        const norm = getNormalizedProto(src, 4.45, Boolean(isLambo || isP900));
        if (!isLambo && !isP900) {
          const npcPaint = new THREE.MeshStandardMaterial({
            color: npcColors[idx % npcColors.length],
            metalness: 0.88,
            roughness: 0.16,
          });
          norm.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const m = child as THREE.Mesh;
              if (m.name === 'body' || (m.material as THREE.MeshStandardMaterial)?.name === 'body') {
                m.material = npcPaint;
              }
            }
          });
        }
        npc.group.clear();
        npc.group.add(norm);
      });

      this.plazaShowCars.forEach((slot, idx) => {
        const isPorsche = idx === 0 && porscheScene;
        const isLambo = idx === 1 && lamboScene;
        const isP900 = idx === 2 && p900Scene;
        const src = isPorsche ? porscheScene : isLambo ? lamboScene : isP900 ? p900Scene : ferrariScene;
        if (!src) return;

        const norm = getNormalizedProto(src, 4.5, Boolean(isPorsche || isLambo || isP900));
        norm.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            (child as THREE.Mesh).castShadow = window.innerWidth >= 768;
          }
        });
        slot.clear();
        slot.add(norm);
      });
    };
  }

  private spawnNpcTraffic() {
    const npcFleet: { color: number; variant: 'mustang' | 'ferrari' | 'porsche' | 'bmw-m3' }[] = [
      { color: 0xdc2626, variant: 'ferrari' },
      { color: 0x1d4ed8, variant: 'mustang' },
      { color: 0xfacc15, variant: 'ferrari' },
      { color: 0xe2e8f0, variant: 'porsche' },
      { color: 0x111827, variant: 'mustang' },
      { color: 0x10b981, variant: 'porsche' },
      { color: 0xb91c1c, variant: 'mustang' },
      { color: 0xf97316, variant: 'ferrari' },
      { color: 0x64748b, variant: 'bmw-m3' },
      { color: 0x7c3aed, variant: 'mustang' },
      { color: 0xff2e93, variant: 'ferrari' },
      { color: 0x00f0ff, variant: 'porsche' },
      { color: 0xf59e0b, variant: 'mustang' },
      { color: 0x3b82f6, variant: 'bmw-m3' },
      { color: 0xec4899, variant: 'porsche' },
      { color: 0x22c55e, variant: 'ferrari' },
    ];

    const npcLimit = this.isPhone ? 2 : npcFleet.length;
    for (let i = 0; i < npcLimit; i++) {
      const spec = npcFleet[i];
      const built = this.createCarMesh(spec.color, spec.variant);
      const isOncoming = i % 2 === 0;
      const laneOffset = isOncoming ? -2.7 : 2.7;
      const speed = isOncoming ? -(0.008 + Math.random() * 0.005) : 0.006 + Math.random() * 0.004;
      const t = 0.08 + (i / npcLimit) * 0.88;

      this.scene.add(built.root);
      this.npcCars.push({ group: built.root, t, speed, baseLane: laneOffset, laneOffset, avoidLane: null });
    }
  }

  private meetMixers: THREE.AnimationMixer[] = [];

  // Parking bays, string lights and dancers around the cars (desktop only)
  private buildCarMeet(
    michelle: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null
  ) {
    if (this.isPhone) return;

    const end = this.roadCurve.getPointAt(1.0);
    const meet = new THREE.Group();
    meet.position.copy(end);
    this.scene.add(meet);

    // Parking bay lines
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });
    const lineGeo = new THREE.PlaneGeometry(0.12, 5.2).rotateX(-Math.PI / 2);
    ([[-4.2, -5.2, 0.5], [6.2, -4.0, -0.65], [-3.4, -12.0, 0.25]] as const).forEach(([x, z, r]) => {
      [-1.5, 1.5].forEach((off) => {
        const line = new THREE.Mesh(lineGeo, lineMat);
        line.position.set(x + Math.cos(r) * off, 0.062, z - Math.sin(r) * off);
        line.rotation.y = r;
        meet.add(line);
      });
    });

    // Sagging string lights overhead: one instanced draw call
    const strands: [number, number, number, number][] = [
      [-10, 3, 10, 1], [-10, -5, 10, -5], [-10, -12, 10, -10],
    ];
    const perStrand = 28;
    const bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.075, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xffc97a, toneMapped: false }),
      strands.length * perStrand
    );
    const mat4 = new THREE.Matrix4();
    const wirePts: THREE.Vector3[] = [];
    let n = 0;
    strands.forEach(([x1, z1, x2, z2]) => {
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i < perStrand; i++) {
        const t = i / (perStrand - 1);
        const pt = new THREE.Vector3(x1 + (x2 - x1) * t, 4.6 - Math.sin(t * Math.PI) * 1.1, z1 + (z2 - z1) * t);
        bulbs.setMatrixAt(n++, mat4.makeTranslation(pt.x, pt.y, pt.z));
        if (prev) wirePts.push(prev, pt);
        prev = pt;
      }
    });
    const wires = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(wirePts),
      new THREE.LineBasicMaterial({ color: 0x0b0814 })
    );
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 4.7, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1f1930, roughness: 0.5 });
    strands.forEach(([x1, z1, x2, z2]) => {
      [[x1, z1], [x2, z2]].forEach(([x, z]) => {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(x, 2.35, z);
        meet.add(pole);
      });
    });
    meet.add(bulbs, wires);
    this.cullableObjects.push({ obj: meet, z: end.z });

    const addPeople = (
      gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null,
      clipName: string,
      extraRotY: number,
      spots: [number, number, number, number][]
    ) => {
      if (!gltf) return;
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const scale = 1.75 / Math.max(0.01, box.max.y - box.min.y);
      const clip = gltf.animations.find((a) => a.name === clipName);
      spots.forEach(([x, z, lx, lz], i) => {
        const person = SkeletonUtils.clone(gltf.scene);
        person.scale.setScalar(scale * (0.96 + (i % 3) * 0.035));
        person.position.set(x, 0.06, z);
        person.rotation.y = Math.atan2(lx - x, lz - z) + extraRotY;
        meet.add(person);
        if (clip) {
          const mixer = new THREE.AnimationMixer(person);
          mixer.clipAction(clip).play();
          mixer.update(i * 0.9);
          this.meetMixers.push(mixer);
        }
      });
    };
    // Dancers beside the cars: [x, z, lookAtX, lookAtZ]. Only 'michelle' is used: the 'human' model is a soldier.
    addPeople(michelle, 'SambaDance', 0, [
      [-1.6, -8.2, 0, 2],
      [0.1, -9.2, 0, 2],
      [1.8, -8.0, 0, 2],
      [3.4, -9.0, 0, 2],
      [4.2, -6.4, 0, 2],
      [-2.4, -6.0, 0, 2],
    ]);
  }

  private spawnNpcPedestrians() {
    const count = window.innerWidth < 768 ? 4 : 14;
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      this.scene.add(group);
      const sideSign = i % 2 === 0 ? -1 : 1;
      this.pedestrians.push({
        group,
        baseT: 0.06 + (i / count) * 0.88,
        sideOffset: sideSign * (7.1 + (i % 3) * 0.55),
        walkSpeed: (i % 2 === 0 ? 1 : -1) * (0.0018 + Math.random() * 0.0012),
      });
    }

    const outfitTints = [0xffffff, 0xff9ec7, 0x99f6ff, 0xffe49e, 0xd8b4fe, 0xffb38a, 0xa7f3d0];
    const loader = new GLTFLoader();

    const attachPedestrianModel = (
      gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] },
      indices: number[],
      extraRotY: number
    ) => {
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const modelHeight = Math.max(0.01, box.max.y - box.min.y);
      const baseScale = 1.78 / modelHeight;
      const walkClip =
        gltf.animations.find((a) => a.name.toLowerCase().includes('walk')) || gltf.animations[0];

      indices.forEach((pedIdx, k) => {
        const ped = this.pedestrians[pedIdx];
        if (!ped) return;
        const clone = SkeletonUtils.clone(gltf.scene);
        const heightVar = 0.94 + (pedIdx % 4) * 0.05;
        clone.scale.setScalar(baseScale * heightVar);
        clone.rotation.y = extraRotY;

        // Give each NPC a distinct outfit tint
        const tint = outfitTints[(pedIdx + k) % outfitTints.length];
        clone.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            if (m.material && !Array.isArray(m.material)) {
              const matClone = m.material.clone() as THREE.MeshStandardMaterial;
              if (matClone.color) {
                matClone.color.multiply(new THREE.Color(tint));
              }
              m.material = matClone;
            }
          }
        });

        ped.group.add(clone);

        if (walkClip) {
          const mixer = new THREE.AnimationMixer(clone);
          const action = mixer.clipAction(walkClip);
          action.play();
          mixer.update(pedIdx * 0.37);
          ped.mixer = mixer;
        }
      });
    };

    this.loadPedestrianGlbsFn = (humanGltf, michelleGltf) => {
      if (humanGltf) attachPedestrianModel(humanGltf, [0, 2, 4, 6, 8, 10, 12], Math.PI);
      if (michelleGltf) attachPedestrianModel(michelleGltf, [1, 3, 5, 7, 9, 11, 13], 0);
    };
  }

  private async preloadAllModelsAndWarmup() {
    const loader = new GLTFLoader();
    loader.setDRACOLoader(this.getSharedDraco());

    const urls = this.isPhone
      ? ([
        '/models/ferrari.glb',
        '/models/2010_lamborghini_reventon_roadster.glb',
        '/models/2023_de_tomaso_p900.glb',
      ] as const)
      : ([
        '/models/ferrari.glb',
        '/models/2010_lamborghini_reventon_roadster.glb',
        '/models/2023_de_tomaso_p900.glb',
        '/models/free_1975_porsche_911_930_turbo.glb',
        '/models/gta_6_lucia.glb',
        '/models/human.glb',
        '/models/michelle.glb',
      ] as const);

    const progress = new Float32Array(urls.length);
    const reportProgress = () => {
      let sum = 0;
      for (let i = 0; i < progress.length; i++) sum += progress[i];
      const pct = Math.min(92, Math.round((sum / urls.length) * 92));
      this.callbacks.onLoadProgress?.(pct);
    };

    const loadOne = (url: string, idx: number) =>
      new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null>((resolve) => {
        loader.load(
          url,
          (gltf) => {
            progress[idx] = 1;
            reportProgress();
            resolve(gltf);
          },
          (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              progress[idx] = Math.min(0.95, ev.loaded / ev.total);
              reportProgress();
            }
          },
          () => {
            progress[idx] = 1;
            reportProgress();
            resolve(null);
          }
        );
      });

    // Download all car, pedestrian, and Lucia models in parallel starting immediately
    const [ferrari, lambo, p900, porsche, lucia, human, michelle] = await Promise.all(
      urls.map((u, i) => loadOne(u, i))
    );

    this.callbacks.onLoadProgress?.(94);

    // Clone and attach all loaded models (falling back gracefully if any failed)
    this.applySecondaryCarsFn?.(ferrari, lambo, p900, porsche);
    if (lucia) this.loadLuciaFn?.(lucia);
    this.loadPedestrianGlbsFn?.(human, michelle);
    this.buildCarMeet(michelle);

    this.callbacks.onLoadProgress?.(96);

    // Warm up GPU: compileAsync shaders, initTexture on every texture, and render 1 full-visibility frame
    try {
      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
      }

      const textures = new Set<THREE.Texture>();
      if (this.scene.environment) textures.add(this.scene.environment);
      if (this.oceanMap) textures.add(this.oceanMap);
      if (this.oceanBump) textures.add(this.oceanBump);

      this.scene.traverse((obj) => {
        const matOrMats = (obj as THREE.Mesh).material;
        if (!matOrMats) return;
        const mats = Array.isArray(matOrMats) ? matOrMats : [matOrMats];
        for (const m of mats) {
          const rec = m as unknown as Record<string, unknown>;
          for (const key of [
            'map',
            'normalMap',
            'roughnessMap',
            'metalnessMap',
            'emissiveMap',
            'bumpMap',
            'aoMap',
            'alphaMap',
            'clearcoatNormalMap',
          ]) {
            const tex = rec[key];
            if (tex instanceof THREE.Texture) textures.add(tex);
          }
        }
      });
      textures.forEach((tex) => {
        if (this.isPhone) this.downscaleTexture(tex, 512);
        this.renderer.initTexture(tex);
      });

      // Render one warmup frame with hidden objects visible and frustum culling off, then restore both
      const prevStates: { obj: THREE.Object3D; visible: boolean; frustumCulled: boolean }[] = [];
      this.scene.traverse((obj) => {
        prevStates.push({ obj, visible: obj.visible, frustumCulled: obj.frustumCulled });
        obj.visible = true;
        obj.frustumCulled = false;
      });
      this.renderer.render(this.scene, this.camera);
      for (let i = 0; i < prevStates.length; i++) {
        const s = prevStates[i];
        s.obj.visible = s.visible;
        s.obj.frustumCulled = s.frustumCulled;
      }
    } catch {
      // keep going even if async warmup hits an edge case
    }

    this.callbacks.onLoadProgress?.(100);
    this.callbacks.onCarReady?.();
    this.callbacks.onWorldReady?.();
  }

  private createSignTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 384;
    const ctx = canvas.getContext('2d')!;

    const bgGrad = ctx.createLinearGradient(0, 0, 768, 384);
    bgGrad.addColorStop(0, '#180a32');
    bgGrad.addColorStop(1, '#2b104c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    ctx.fillStyle = accent;
    ctx.font = 'bold 28px monospace';
    ctx.fillText('LEONIDA MISSION ZONE', 44, 72);

    ctx.shadowColor = accent;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(title.slice(0, 22), 44, 162);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#f1eaff';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(subtitle.slice(0, 44), 44, 222);

    ctx.fillStyle = accent;
    ctx.fillRect(44, 274, 380, 62);
    ctx.fillStyle = '#080312';
    ctx.font = 'bold 27px monospace';
    ctx.fillText('TAP TO VIEW / REGISTER', 60, 315);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private buildLandmarks() {
    ROAD_STOPS.forEach((stop) => {
      if (stop.id === 'hero' || stop.id === 'register') return;

      const stopRoadT = this.toRoadT(stop.t);
      const p = this.roadCurve.getPointAt(stopRoadT);
      const tan = this.roadCurve.getTangentAt(stopRoadT).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();

      const sideMult = stop.side === 'left' ? -1 : 1;
      // Place on outer sidewalk edge (9.0m) with compact ±2.2m posts so neither post ever touches the 5.8m road
      const offsetDist = 9.0;
      const pos = p.clone().addScaledVector(right, sideMult * offsetDist);

      const ev = EVENTS.find((e) => e.id === stop.id);
      const accentStr = ev ? ev.accentColor : stop.side === 'left' ? '#00f0ff' : '#ff2e93';
      const accentHex = ev ? ev.accentHex : stop.side === 'left' ? 0x00f0ff : 0xff2e93;
      const subtitle = ev ? ev.tagline : 'Techfiesta 26-27 • Shree Devi College';

      const group = new THREE.Group();
      group.position.copy(pos);
      group.position.y = 0.16; // Sit flush on sidewalk surface
      group.lookAt(p.clone().addScaledVector(tan, -18).setY(0.16));

      const pillarGeo = new THREE.BoxGeometry(0.32, 5.0, 0.32);
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e1433, metalness: 0.7, roughness: 0.35 });
      const stripGeo = new THREE.BoxGeometry(0.1, 4.6, 0.36);
      const stripMat = new THREE.MeshBasicMaterial({ color: accentHex, toneMapped: false });
      const pL = new THREE.Mesh(pillarGeo, pillarMat);
      pL.position.set(-2.2, 2.5, -0.34);
      const sL = new THREE.Mesh(stripGeo, stripMat);
      sL.position.set(-2.2, 2.5, -0.34);
      const pR = pL.clone();
      pR.position.x = 2.2;
      const sR = sL.clone();
      sR.position.x = 2.2;
      group.add(pL, pR, sL, sR);

      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 3.5, 0.16),
        new THREE.MeshBasicMaterial({ color: accentHex, toneMapped: false })
      );
      frame.position.set(0, 4.9, -0.1);
      group.add(frame);

      const tex = this.createSignTexture(stop.label, subtitle, accentStr);
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(6.5, 3.25),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false })
      );
      board.position.set(0, 4.9, 0.06);
      board.userData = { stopId: stop.id };
      group.add(board);

      this.scene.add(group);
      this.landmarks.push({ stop, mesh: group, hitMesh: board });
      this.cullableObjects.push({ obj: group, z: pos.z });
    });
  }

  public refreshLandmarks() {
    for (const lm of this.landmarks) {
      this.scene.remove(lm.mesh);
    }
    this.landmarks = [];
    this.buildLandmarks();
  }

  public setScrollProgress(progress: number) {
    this.targetT = THREE.MathUtils.clamp(
      this.toRoadT(progress),
      this.PLAYER_MIN_T,
      this.PLAYER_MAX_T
    );
  }

  public setSteerInput(dir: number) {
    this.steerInput = THREE.MathUtils.clamp(dir, -1, 1);
  }

  public toggleCameraView(): boolean {
    this.isFirstPerson = !this.isFirstPerson;
    return this.isFirstPerson;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private onPointerUp = (e: PointerEvent) => {
    const moved = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (moved > 10) return;

    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, a, input, select, .modal-panel, .top-hud, .bottom-hud, .event-console')) {
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.landmarks.map((l) => l.hitMesh));
    if (hits.length > 0) {
      const stopId = hits[0].object.userData.stopId as string | undefined;
      if (stopId) this.callbacks.onSelectStop(stopId);
    }
  };

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w === this.lastResizeW && h === this.lastResizeH) return;
    // Ignore address-bar height-only changes under 150px on phones
    if (this.isPhone && w === this.lastResizeW && Math.abs(h - this.lastResizeH) < 150) return;
    this.lastResizeW = w;
    this.lastResizeH = h;

    this.useComposer = false;
    const pr = this.isPhone ? Math.min(window.devicePixelRatio, 1.25) : Math.min(window.devicePixelRatio, 2);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    if (this.composer && this.aoMotionPass) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.aoMotionPass.uniforms.uIsMobile.value = 0.0;
      this.aoMotionPass.uniforms.uAspect.value = this.camera.aspect;
      this.aoMotionPass.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
      this.aoMotionPass.uniforms.uResolution.value.set(
        Math.max(1, Math.floor(w * pr)),
        Math.max(1, Math.floor(h * pr))
      );
    }
  };

  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.camera.position.z < this.roadCurve.getPointAt(1.0).z + 60) {
      for (const mx of this.meetMixers) mx.update(dt);
    }
    const elapsed = this.clock.getElapsedTime();

    // Animate ocean wave shimmer
    this.oceanMap.offset.y -= dt * 0.09;
    this.oceanBump.offset.y -= dt * 0.14;

    // Update NPC Traffic Cars with latched avoidance + hard non-overlap clamp (never clip inside player car!)
    for (const npc of this.npcCars) {
      npc.t += npc.speed * dt;
      if (npc.t > 0.98) npc.t = 0.02;
      if (npc.t < 0.02) npc.t = 0.98;

      const tDist = Math.abs(npc.t - this.currentT);
      npc.group.visible = tDist < 0.19;
      if (!npc.group.visible) continue;
      const nearCarShadow = this.sunLight.castShadow && tDist < 0.032;
      if (npc.group.userData.lastCast !== nearCarShadow) {
        npc.group.userData.lastCast = nearCarShadow;
        npc.group.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).castShadow = nearCarShadow;
        });
      }
      const lDist = Math.abs(npc.laneOffset - this.laneOffset);
      if (npc.avoidLane === null) {
        if (tDist < 0.055 && lDist < 2.65) {
          npc.avoidLane = this.laneOffset >= 0 ? -3.3 : 3.3;
        }
      } else if (tDist > 0.07 || Math.abs(npc.baseLane - this.laneOffset) > 3.1) {
        npc.avoidLane = null;
      }

      const targetNpcLane = npc.avoidLane !== null ? npc.avoidLane : npc.baseLane;
      npc.laneOffset = THREE.MathUtils.lerp(npc.laneOffset, targetNpcLane, 0.12);

      // Hard separation safety so an NPC can never overlap the player's car body
      if (tDist < 0.025 && Math.abs(npc.laneOffset - this.laneOffset) < 2.3) {
        const pushSide = npc.laneOffset >= this.laneOffset ? 1 : -1;
        npc.laneOffset = THREE.MathUtils.clamp(this.laneOffset + pushSide * 2.4, -4.5, 4.5);
      }

      // Trigger subtle Doppler air-whoosh when passing an NPC car at highway speed
      if (tDist < 0.011 && Math.abs(this.velocity) > 0.018 && Math.abs(npc.laneOffset - this.laneOffset) < 5.5) {
        this.callbacks.onPassCar?.();
      }

      const p = this.roadCurve.getPointAt(npc.t, this._p);
      const tan = this.roadCurve.getTangentAt(npc.t, this._tan).normalize();
      const right = this._right.crossVectors(tan, this._up).normalize();
      const pos = this._pos.copy(p).addScaledVector(right, npc.laneOffset);
      npc.group.position.copy(pos);

      const lookDir = npc.speed > 0 ? -1 : 1;
      npc.group.lookAt(this._look.copy(pos).addScaledVector(tan, lookDir * 5));
    }

    // Update Realistic Animated Human Pedestrians (cull distant off-screen pedestrians)
    for (const ped of this.pedestrians) {
      ped.baseT += ped.walkSpeed * dt;
      if (ped.baseT > 0.97) ped.baseT = 0.03;
      if (ped.baseT < 0.03) ped.baseT = 0.97;

      ped.group.visible = Math.abs(ped.baseT - this.currentT) < 0.14;
      if (!ped.group.visible) continue;

      const p = this.roadCurve.getPointAt(ped.baseT, this._p);
      const tan = this.roadCurve.getTangentAt(ped.baseT, this._tan).normalize();
      const right = this._right.crossVectors(tan, this._up).normalize();
      const pos = this._pos.copy(p).addScaledVector(right, ped.sideOffset);
      pos.y = 0.16;
      ped.group.position.copy(pos);

      const walkDir = ped.walkSpeed >= 0 ? 1 : -1;
      ped.group.lookAt(this._look.copy(pos).addScaledVector(tan, walkDir * 3));
      ped.mixer?.update(dt);
    }

    this.luciaMixer?.update(dt);
    if (this.luciaSpot) {
      // Keep Lucia's feet planted; subtle stance sway facing the parked car
      this.luciaSpot.position.copy(this.luciaBasePos);
      this.luciaSpot.rotation.y = this.luciaBaseRotY + Math.sin(elapsed * 0.55) * 0.05;

      // Subtle relative breathing & head look (never overwrite bind/rest rotations)
      if (!this.luciaMixer) {
        if (this.luciaBones.spine) {
          this.luciaTmpEuler.set(Math.sin(elapsed * 1.6) * 0.015, 0, Math.sin(elapsed * 0.9) * 0.01);
          this.luciaTmpQuat.setFromEuler(this.luciaTmpEuler);
          this.luciaBones.spine.bone.quaternion.copy(this.luciaBones.spine.rest).multiply(this.luciaTmpQuat);
        }
        if (this.luciaBones.head) {
          this.luciaTmpEuler.set(Math.sin(elapsed * 1.2) * 0.02, Math.sin(elapsed * 0.8) * 0.07, 0);
          this.luciaTmpQuat.setFromEuler(this.luciaTmpEuler);
          this.luciaBones.head.bone.quaternion.copy(this.luciaBones.head.rest).multiply(this.luciaTmpQuat);
        }
      }
    }

    // Player Car movement & smooth frame-rate-independent NPC Overtake Logic
    const prevT = this.currentT;
    const tLerp = 1 - Math.exp(-5.2 * dt);
    this.currentT = THREE.MathUtils.lerp(this.currentT, this.targetT, tLerp);
    const deltaT = this.currentT - prevT;
    const instVel = deltaT / Math.max(dt, 0.008);
    const velRate = Math.abs(instVel) < Math.abs(this.velocity) ? 9.5 : 12.0;
    this.velocity = THREE.MathUtils.lerp(this.velocity, instVel, 1 - Math.exp(-velRate * dt));

    if (this.steerInput !== 0) {
      this.baseLaneOffset = THREE.MathUtils.clamp(
        this.baseLaneOffset + this.steerInput * dt * 6.8,
        -4.3,
        4.3
      );
    }

    // Latched, jitter-free overtaking: only trigger when moving and hold target lane until fully clear
    const normProgress = this.toNormProgress(this.currentT);
    const isApproachingPlaza = normProgress >= 0.91;
    const isParkedAtEnd = normProgress >= 0.975;
    if (isApproachingPlaza) {
      this.overtakeTargetLane = null;
    } else if (Math.abs(this.velocity) > 0.004) {
      if (this.overtakeTargetLane === null) {
        for (const npc of this.npcCars) {
          const tDiff = Math.abs(this.currentT - npc.t);
          const laneDiff = Math.abs(this.baseLaneOffset - npc.laneOffset);
          if (tDiff < 0.042 && laneDiff < 2.0) {
            this.overtakeTargetLane = npc.laneOffset > 0 ? -0.9 : 1.1;
            break;
          }
        }
      } else {
        const stillNearAny = this.npcCars.some(
          (npc) =>
            Math.abs(this.currentT - npc.t) < 0.058 &&
            Math.abs(this.baseLaneOffset - npc.laneOffset) < 2.0
        );
        if (!stillNearAny) {
          this.overtakeTargetLane = null;
        }
      }
    } else {
      this.overtakeTargetLane = null;
    }

    // Drive straight down the center into the plaza spotlight
    const desiredLane = isApproachingPlaza
      ? 0.0
      : this.overtakeTargetLane !== null
        ? this.overtakeTargetLane
        : this.baseLaneOffset;
    const overtakeRoll =
      this.overtakeTargetLane !== null ? (this.overtakeTargetLane < 0 ? 0.035 : -0.035) : 0;

    const prevLane = this.laneOffset;
    this.laneOffset = THREE.MathUtils.lerp(this.laneOffset, desiredLane, 1 - Math.exp(-4.5 * dt));
    const lateralSpeed = (this.laneOffset - prevLane) / Math.max(dt, 0.008);

    const roadPos = this.roadCurve.getPointAt(this.currentT, this._p);
    const lookT = Math.min(0.999, this.currentT + 0.014);
    const nextRoadPos = this.roadCurve.getPointAt(lookT, this._look);
    const tangent = this.roadCurve.getTangentAt(this.currentT, this._tan).normalize();
    const right = this._right.crossVectors(tangent, this._up).normalize();

    const playerPos = this._playerPos.copy(roadPos).addScaledVector(right, this.laneOffset);
    const laneNextPos = this._laneNextPos.copy(nextRoadPos).addScaledVector(right, this.laneOffset);

    const mph = isParkedAtEnd ? 0 : Math.min(165, Math.round(Math.abs(this.velocity) * 2400));
    const dir: 'DRIVE' | 'REVERSE' | 'PARK' =
      isParkedAtEnd || mph < 2 ? 'PARK' : this.velocity >= 0 ? 'DRIVE' : 'REVERSE';
    this.callbacks.onSpeedChange(mph, dir);

    this.carGroup.position.copy(playerPos);
    this.carGroup.lookAt(laneNextPos);
    this.carBody.position.y = 0;
    this.carBody.rotation.y = THREE.MathUtils.lerp(this.carBody.rotation.y, Math.PI, 1 - Math.exp(-6.0 * dt));

    // Low golden-hour evening sun casts long dramatic shadows across the road & buildings
    this.sunTarget.position.copy(playerPos);
    this.sunLight.position.set(playerPos.x + 38, 11.5, playerPos.z - 28);
    this.carBody.rotation.z = THREE.MathUtils.lerp(
      this.carBody.rotation.z,
      overtakeRoll - this.steerInput * 0.045,
      0.12
    );

    this.allWheels.forEach((w) => {
      w.rotation.x -= deltaT * 190;
    });

    // Nearest stop detection (mapped back to normalized 0..1 progress)
    let nearest: RoadStop | null = null;
    let minDist = Infinity;
    for (const stop of ROAD_STOPS) {
      const d = Math.abs(normProgress - stop.t);
      if (d < minDist) {
        minDist = d;
        nearest = stop;
      }
    }
    const active = minDist < 0.055 ? nearest : null;
    if ((active?.id ?? null) !== this.activeStopId) {
      this.activeStopId = active?.id ?? null;
    }
    this.callbacks.onStopChange(active, normProgress);

    const desiredFocusYaw =
      active?.side === 'left' ? -0.18 : active?.side === 'right' ? 0.18 : 0;
    this.focusSideYaw = THREE.MathUtils.lerp(this.focusSideYaw, desiredFocusYaw, 1 - Math.exp(-4.0 * dt));

    const wheelSteer = THREE.MathUtils.clamp(-lateralSpeed * 0.05 - this.steerInput * 0.25, -0.35, 0.35);
    this.frontWheels.forEach((fw) => {
      fw.rotation.y = THREE.MathUtils.lerp(fw.rotation.y, wheelSteer, 0.15);
    });

    // Turn Ferrari GLB headlights & taillights on/off according to driving state
    const isDriving = !isParkedAtEnd && (mph >= 1 || Math.abs(this.velocity) > 0.0001 || normProgress > 0.005);
    const isBraking = !isParkedAtEnd && (mph < this.prevMph - 1 || this.velocity < -0.0005 || mph < 2);
    this.prevMph = mph;
    const headTargetIntensity = isDriving ? 2.4 : 0.0;
    const headLerp = 1 - Math.exp(-10 * dt);
    this.playerHeadlights.forEach((h) => {
      const mat = h.material as THREE.MeshStandardMaterial;
      if ('emissiveIntensity' in mat) {
        mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, headTargetIntensity, headLerp);
      }
    });
    const tailTargetIntensity = isParkedAtEnd ? 0.05 : isBraking ? 2.2 : 0.75;
    this.taillights.forEach((t) => {
      const mat = t.material as THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial;
      if ('emissiveIntensity' in mat) {
        mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, tailTargetIntensity, 0.25);
      } else {
        mat.color.setHex(isBraking ? 0xff1e3c : 0xc40a26);
      }
    });
    this.playerBrakeSprites.forEach((s) => {
      const mat = s.material as THREE.SpriteMaterial;
      mat.opacity = THREE.MathUtils.lerp(mat.opacity, isBraking ? 0.98 : 0.42, 0.25);
      const targetW = isBraking ? 0.85 : 0.56;
      const targetH = isBraking ? 0.52 : 0.36;
      s.scale.set(
        THREE.MathUtils.lerp(s.scale.x, targetW, 0.25),
        THREE.MathUtils.lerp(s.scale.y, targetH, 0.25),
        1
      );
    });

    // Smoothly swing camera to show the FRONT of the vehicle when scrolling in reverse
    const targetRev = !isParkedAtEnd && this.velocity < -0.002 ? 1 : 0;
    this.reverseCamBlend = THREE.MathUtils.lerp(this.reverseCamBlend, targetRev, 0.08);
    const dirSign = 1 - 2 * this.reverseCamBlend; // +1 forward (behind car), -1 reverse (in front looking at front)

    const isMobile = window.innerWidth < 768;
    const isPortrait = window.innerHeight > window.innerWidth;
    let highwayCamPos: THREE.Vector3;
    let highwayCamLook: THREE.Vector3;

    if (isParkedAtEnd) {
      // Cinematic 360° GTA-style showcase orbit around the car in the center of the plaza
      this.finaleOrbitAngle += dt * 0.35;
      const orbitRadius = isPortrait ? 10.5 : isMobile ? 8.6 : 7.6;
      highwayCamPos = this._camPos.set(
        playerPos.x + Math.sin(this.finaleOrbitAngle) * orbitRadius,
        isPortrait ? 3.3 : isMobile ? 2.85 : 2.6,
        playerPos.z + Math.cos(this.finaleOrbitAngle) * orbitRadius
      );
      highwayCamLook = this._camLook.set(playerPos.x, 1.15, playerPos.z);
    } else if (this.isFirstPerson) {
      this.finaleOrbitAngle = 0;
      // Smooth first-person cockpit driver seat view without high-frequency jitter
      highwayCamPos = this._camPos
        .copy(playerPos)
        .addScaledVector(tangent, -0.05 * dirSign)
        .addScaledVector(right, -0.35);
      highwayCamPos.y += 1.06;
      highwayCamLook = this._camLook
        .copy(playerPos)
        .addScaledVector(tangent, 22 * dirSign)
        .addScaledVector(right, -0.35 + this.focusSideYaw * (isMobile ? 4.5 : 7.5));
      highwayCamLook.y += 0.98;
    } else {
      this.finaleOrbitAngle = 0;
      const speedNorm = Math.min(1, mph / 150);
      const isHeroIdle = normProgress < 0.03 && mph < 2;
      const isStopShowcase = Boolean(active && active.id !== 'hero' && mph < 12);

      // Sweeping low-angle hero crane arc at start, & dynamic 3/4 action chase while driving
      const heroSweepX = isHeroIdle ? Math.sin(elapsed * 0.34) * 1.9 : 0;
      const heroSweepY = isHeroIdle ? Math.cos(elapsed * 0.28) * 0.26 : 0;
      const cineBreathY = Math.sin(elapsed * 1.25) * 0.05;
      const showcaseDrop = isStopShowcase ? -0.42 : 0;
      const showcaseSwing = isStopShowcase ? (active?.side === 'left' ? 1.05 : -1.05) : 0;

      // Dynamic lateral swing when overtaking or steering for 3/4 action car framing
      const desiredLag = THREE.MathUtils.clamp(-lateralSpeed * 0.16 - this.steerInput * 0.95, -1.65, 1.65);
      this.camLateralLag = THREE.MathUtils.lerp(this.camLateralLag, desiredLag, 1 - Math.exp(-5.0 * dt));

      const accelPull = isBraking ? -0.35 : speedNorm * 0.85;
      const camBack = (isPortrait ? 8.2 : isMobile ? 7.0 : 5.9) + accelPull + (isHeroIdle ? 0.65 : 0);
      // Swoop lower toward the wet asphalt reflections at high speed
      const camHeight =
        (isPortrait ? 3.2 : isMobile ? 2.75 : 2.35) - speedNorm * 0.52 + heroSweepY + cineBreathY + showcaseDrop;
      const lookAhead = (isPortrait ? 13 : 10.5) + speedNorm * 4.5;

      highwayCamPos = this._camPos
        .copy(playerPos)
        .addScaledVector(tangent, -camBack * dirSign)
        .addScaledVector(right, -this.focusSideYaw * (isMobile ? 3.4 : 5.8) + heroSweepX + showcaseSwing + this.camLateralLag);
      highwayCamPos.y += camHeight;
      highwayCamLook = this._camLook
        .copy(playerPos)
        .addScaledVector(tangent, lookAhead * dirSign)
        .addScaledVector(right, this.focusSideYaw * (isMobile ? 6 : 10.5) - this.camLateralLag * 0.25);
      highwayCamLook.y += 1.15 - speedNorm * 0.12;
    }

    // Speed-reactive action FOV surge (+12 deg at top speed, -3 deg braking compression)
    const speedNormFov = isParkedAtEnd ? 0 : Math.min(1, mph / 150);
    const baseFov = isPortrait ? 72 : 48;
    const targetFov = baseFov + speedNormFov * 12.0 - (isBraking && mph > 15 ? 3.0 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-6.0 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Procedural dynamic lighting updates (desktop only; phones use hemiLight + sunLight + emissives/decals)
    if (!this.isPhone && this.carHeadlight && this.carBrakeLight && this.carNeonLight && this.streetLampSpot && this.boardPoolLight) {
      this.carHeadlight.position.copy(playerPos).addScaledVector(tangent, 2.25).setY(0.72);
      this.carHeadlightTarget.position.copy(playerPos).addScaledVector(tangent, 18.0).setY(0.0);
      this.carHeadlight.intensity = THREE.MathUtils.lerp(this.carHeadlight.intensity, isDriving ? 125 : 0, 1 - Math.exp(-10 * dt));
      if (this.carHeadlightR) {
        this.carHeadlightR.intensity = THREE.MathUtils.lerp(this.carHeadlightR.intensity, isDriving ? 95 : 0, 1 - Math.exp(-10 * dt));
      }
      this.carBrakeLight.position.copy(playerPos).addScaledVector(tangent, -3.1).setY(0.75);
      this.carBrakeLight.intensity = THREE.MathUtils.lerp(this.carBrakeLight.intensity, isParkedAtEnd ? 0.5 : isBraking ? 18.0 : 6.8, 0.2);
      this.carNeonLight.position.copy(playerPos).setY(0.55);
      this.carNeonLight.color.setHex(active?.side === 'right' ? 0xff2e93 : 0x00f0ff);

      // Snap the shadow-casting streetlamp spotlight to the actual nearest streetlamp bulb object
      if (this.lampBulbPositions.length > 0) {
        let bestBulb = this.lampBulbPositions[0];
        let bestDistSq = playerPos.distanceToSquared(bestBulb.pos);
        for (let i = 1; i < this.lampBulbPositions.length; i++) {
          const dSq = playerPos.distanceToSquared(this.lampBulbPositions[i].pos);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestBulb = this.lampBulbPositions[i];
          }
        }
        this.streetLampSpot.position.copy(bestBulb.pos);
        this.streetLampTarget.position.copy(bestBulb.target);
        const fade = THREE.MathUtils.clamp(1 - bestDistSq / (22 * 22), 0.15, 1);
        this.streetLampSpot.intensity = 48 * fade;
      }

      // Nearest event board casts neon cyan/pink light & shadow onto the wet road & car
      if (nearest && nearest.id !== 'hero' && nearest.id !== 'register') {
        const bRoadT = this.toRoadT(nearest.t);
        const bp = this.roadCurve.getPointAt(bRoadT, this._p);
        const bTan = this.roadCurve.getTangentAt(bRoadT, this._tan).normalize();
        const bRight = this._right.crossVectors(bTan, this._up).normalize();
        const bSide = nearest.side === 'left' ? -1 : 1;
        const targetBoardPos = this._targetBoardPos.copy(bp).addScaledVector(bRight, bSide * 7.2).setY(4.5);
        const lerpAlpha = 1 - Math.exp(-8.0 * dt);
        this.boardPoolLight.position.lerp(targetBoardPos, lerpAlpha);
        this.boardPoolTarget.position.lerp(bp, lerpAlpha);
        const bEv = EVENTS.find((e) => e.id === nearest.id);
        this.boardPoolLight.color.setHex(bEv ? bEv.accentHex : nearest.side === 'left' ? 0x00f0ff : 0xff2e93);
      }
    }
    this.hemiLight.intensity = 0.32 + Math.sin(normProgress * Math.PI) * 0.08;

    // On phones, hide static city/buildings/landmarks beyond 120m from camera
    if (this.isPhone) {
      const camZ = playerPos.z;
      for (let i = 0; i < this.cullableObjects.length; i++) {
        const item = this.cullableObjects[i];
        item.obj.visible = Math.abs(item.z - camZ) <= 120;
      }
    }

    // Frame-rate-independent Steadicam camera follow (lock cockpit position in 1st person so it never lags out the rear)
    if (this.isFirstPerson && !isParkedAtEnd) {
      this.camera.position.copy(highwayCamPos);
    } else {
      const camLerp = 1 - Math.exp(-(isParkedAtEnd ? 5.0 : 14) * dt);
      this.camera.position.lerp(highwayCamPos, camLerp);
    }
    if (!this.camLookInit) {
      this.camLookCurrent.copy(highwayCamLook);
      this.camLookInit = true;
    } else if (this.isFirstPerson && !isParkedAtEnd) {
      this.camLookCurrent.lerp(highwayCamLook, 1 - Math.exp(-28 * dt));
    } else {
      const lookLerp = 1 - Math.exp(-(isParkedAtEnd ? 6.0 : 13) * dt);
      this.camLookCurrent.lerp(highwayCamLook, lookLerp);
    }
    this.camera.lookAt(this.camLookCurrent);

    const rollScale = this.isFirstPerson ? 0.45 : 1.0;
    const desiredRoll = isParkedAtEnd
      ? 0
      : THREE.MathUtils.clamp((-lateralSpeed * 0.011 - this.steerInput * 0.036) * rollScale, -0.055, 0.055);
    this.camRoll = THREE.MathUtils.lerp(this.camRoll, desiredRoll, 1 - Math.exp(-7.0 * dt));
    this.camera.rotateZ(this.camRoll);

    // Keep square dust sprites hidden so only crisp rain streaks appear
    if (this.speedParticles) {
      this.speedParticles.visible = false;
    }

    // Update light evening rain streaks around the player car
    if (this.rainLines) {
      this.rainLines.position.set(playerPos.x, 0, playerPos.z);
      const rAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      const rArr = rAttr.array as Float32Array;
      const fallY = dt * 21;
      const slantZ = dt * 3.2;
      for (let i = 0; i < rArr.length; i += 6) {
        rArr[i + 1] -= fallY;
        rArr[i + 4] -= fallY;
        rArr[i + 2] += slantZ;
        rArr[i + 5] += slantZ;
        if (rArr[i + 4] < 0) {
          const rx = (Math.random() - 0.5) * 30;
          const ry = 10 + Math.random() * 5;
          const rz = (Math.random() - 0.5) * 42;
          rArr[i] = rx;
          rArr[i + 1] = ry;
          rArr[i + 2] = rz;
          rArr[i + 3] = rx - 0.08;
          rArr[i + 4] = ry - 0.85;
          rArr[i + 5] = rz + 0.16;
        }
      }
      rAttr.needsUpdate = true;
    }

    // Faint peripheral edge speed streaks above 60 mph (no composer needed)
    if (this.edgeStreaks && this.edgeStreakMat) {
      const activeStreak = !isParkedAtEnd && mph > 60;
      this.edgeStreaks.visible = activeStreak;
      if (activeStreak) {
        const streakStrength = Math.min(1, (mph - 60) / 85);
        this.edgeStreakMat.opacity = THREE.MathUtils.lerp(this.edgeStreakMat.opacity, streakStrength * 0.24, 0.16);
        const sAttr = this.edgeStreaks.geometry.getAttribute('position') as THREE.BufferAttribute;
        const sArr = sAttr.array as Float32Array;
        const rush = dt * (8 + streakStrength * 14);
        for (let i = 0; i < sArr.length; i += 6) {
          sArr[i + 2] += rush;
          sArr[i + 5] += rush;
          if (sArr[i + 5] > -0.6) {
            const ang = (i / sArr.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
            const rad = 1.05 + Math.random() * 0.45;
            const zStart = -4.2 - Math.random() * 2.5;
            const x = Math.cos(ang) * rad * 1.45;
            const y = Math.sin(ang) * rad;
            sArr[i] = x;
            sArr[i + 1] = y;
            sArr[i + 2] = zStart;
            sArr[i + 3] = x * 0.92;
            sArr[i + 4] = y * 0.92;
            sArr[i + 5] = zStart + 0.85;
          }
        }
        sAttr.needsUpdate = true;
      }
    }

    if (this.useComposer && this.composer && this.aoMotionPass) {
      const targetBlur = isParkedAtEnd || mph < 4 ? 0 : Math.min(1, mph / 150) * 0.075;
      this.motionBlurAmount = THREE.MathUtils.lerp(this.motionBlurAmount, targetBlur, 0.18);
      this.aoMotionPass.uniforms.uBlur.value = this.motionBlurAmount;
      this.aoMotionPass.uniforms.uTime.value = elapsed;
      this.aoMotionPass.uniforms.uSunViewDir.value
        .copy(this.sunLight.position)
        .sub(this.sunTarget.position)
        .normalize()
        .transformDirection(this.camera.matrixWorldInverse);
      this.aoMotionPass.uniforms.tDepth.value = this.composer.readBuffer.depthTexture;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.debugEl) {
      this.debugFrames++;
      const nowMs = performance.now();
      const span = nowMs - this.debugLastSample;
      if (span >= 250) {
        this.debugFps = Math.round((this.debugFrames / span) * 1000);
        this.debugFrames = 0;
        this.debugLastSample = nowMs;
      }
      const rInfo = this.renderer.info.render;
      const mInfo = this.renderer.info.memory;
      this.debugEl.textContent = `${this.isPhone ? 'PHONE' : 'DESKTOP'} | FPS: ${this.debugFps} | Calls: ${rInfo.calls} | Tris: ${rInfo.triangles.toLocaleString()} | Tex: ${mInfo.textures}`;
    }
  };

  public destroy() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('fullscreenchange', this.onResize);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.debugEl?.remove();
    this.composer?.dispose();
    this.renderer.dispose();
  }

  private buildSpeedParticles() {
    const pCount = 48;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 14;
      pPos[i * 3 + 1] = 0.4 + Math.random() * 4.2;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 24;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    this.speedParticleMat = new THREE.PointsMaterial({
      color: 0xffd7a8,
      size: 0.14,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.speedParticles = new THREE.Points(pGeo, this.speedParticleMat);
    this.scene.add(this.speedParticles);

    // Light evening rain (160 thin streaks in 1 single LineSegments draw call)
    const rainCount = 160;
    const rainPos = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 30;
      const ry = Math.random() * 14;
      const rz = (Math.random() - 0.5) * 42;
      const idx = i * 6;
      rainPos[idx] = rx;
      rainPos[idx + 1] = ry;
      rainPos[idx + 2] = rz;
      rainPos[idx + 3] = rx - 0.08;
      rainPos[idx + 4] = ry - 0.85;
      rainPos[idx + 5] = rz + 0.16;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.scene.add(this.rainLines);

    // Faint peripheral edge streaks above 60 mph attached to camera
    const streakCount = 36;
    const streakPos = new Float32Array(streakCount * 6);
    for (let i = 0; i < streakCount; i++) {
      const ang = (i / streakCount) * Math.PI * 2;
      const rad = 1.05 + (i % 3) * 0.18;
      const zStart = -1.6 - (i % 5) * 0.9;
      const x = Math.cos(ang) * rad * 1.45;
      const y = Math.sin(ang) * rad;
      const idx = i * 6;
      streakPos[idx] = x;
      streakPos[idx + 1] = y;
      streakPos[idx + 2] = zStart;
      streakPos[idx + 3] = x * 0.92;
      streakPos[idx + 4] = y * 0.92;
      streakPos[idx + 5] = zStart + 0.85;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
    this.edgeStreakMat = new THREE.LineBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.edgeStreaks = new THREE.LineSegments(streakGeo, this.edgeStreakMat);
    this.edgeStreaks.visible = false;
    this.edgeStreaks.frustumCulled = false;
    this.scene.add(this.camera);
    this.camera.add(this.edgeStreaks);
  }
}
