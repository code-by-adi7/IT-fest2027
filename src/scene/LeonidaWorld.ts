import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EVENTS, ROAD_STOPS, RoadStop } from '../data/festData';

/**
 * Subtle half-resolution Horizon-Based GTAO + bilateral denoise pass for desktop WebGLRenderer.
 */
class HalfResGtaoPass extends Pass {
  private gtaoRT: THREE.WebGLRenderTarget;
  private denoiseRT: THREE.WebGLRenderTarget;
  private gtaoMat: THREE.ShaderMaterial;
  private denoiseMat: THREE.ShaderMaterial;
  private compositeMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  public tDepth: THREE.Texture | null = null;

  constructor(width: number, height: number, camera: THREE.PerspectiveCamera) {
    super();
    const hw = Math.max(1, Math.floor(width * 0.5));
    const hh = Math.max(1, Math.floor(height * 0.5));
    this.gtaoRT = new THREE.WebGLRenderTarget(hw, hh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.denoiseRT = new THREE.WebGLRenderTarget(hw, hh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    this.gtaoMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uHalfRes: { value: new THREE.Vector2(hw, hh) },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) },
        uAspect: { value: camera.aspect },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tDepth;
        uniform vec2 uHalfRes;
        uniform float uNear;
        uniform float uFar;
        uniform float uTanHalfFov;
        uniform float uAspect;
        varying vec2 vUv;

        float getViewZ(vec2 uv) {
          float d = texture2D(tDepth, clamp(uv, 0.001, 0.999)).x;
          float zNdc = d * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / (uFar + uNear - zNdc * (uFar - uNear));
        }

        vec3 getViewPos(vec2 uv, float z) {
          vec2 ndc = uv * 2.0 - 1.0;
          return vec3(ndc.x * uAspect * uTanHalfFov * z, ndc.y * uTanHalfFov * z, -z);
        }

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          float cz = getViewZ(vUv);
          if (cz > 120.0) {
            gl_FragColor = vec4(1.0);
            return;
          }
          vec3 cPos = getViewPos(vUv, cz);
          vec3 n = normalize(cross(dFdx(cPos), dFdy(cPos)));
          vec2 texel = 1.0 / uHalfRes;
          float radPx = clamp(24.0 / max(cz, 2.5), 2.0, 16.0);
          float jitter = hash12(gl_FragCoord.xy) * 6.2831853;

          float occ = 0.0;
          for (int i = 0; i < 4; i++) {
            float ang = jitter + float(i) * 1.5707963;
            vec2 dir = vec2(cos(ang), sin(ang));
            float maxSin = 0.0;
            for (int s = 1; s <= 3; s++) {
              vec2 suv = vUv + dir * texel * radPx * (float(s) / 3.0);
              float sz = getViewZ(suv);
              vec3 diff = getViewPos(suv, sz) - cPos;
              float dist = length(diff);
              if (dist > 0.05 && dist < 3.5) {
                float h = dot(diff / dist, n);
                float falloff = 1.0 - smoothstep(1.2, 3.5, dist);
                maxSin = max(maxSin, clamp(h, 0.0, 1.0) * falloff);
              }
            }
            occ += maxSin;
          }
          float ao = 1.0 - (occ * 0.25) * 0.72 * smoothstep(120.0, 22.0, cz);
          gl_FragColor = vec4(clamp(ao, 0.25, 1.0), 0.0, 0.0, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.denoiseMat = new THREE.ShaderMaterial({
      uniforms: {
        tAo: { value: this.gtaoRT.texture },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tAo;
        uniform sampler2D tDepth;
        uniform vec2 uTexel;
        varying vec2 vUv;

        void main() {
          float cd = texture2D(tDepth, vUv).x;
          float sum = 0.0;
          float wSum = 0.0;
          for (int x = -1; x <= 1; x++) {
            for (int y = -1; y <= 1; y++) {
              vec2 uv = clamp(vUv + vec2(float(x), float(y)) * uTexel * 1.5, 0.001, 0.999);
              float sd = texture2D(tDepth, uv).x;
              float w = exp(-abs(cd - sd) * 800.0);
              sum += texture2D(tAo, uv).r * w;
              wSum += w;
            }
          }
          gl_FragColor = vec4(sum / max(wSum, 0.0001), 0.0, 0.0, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this.denoiseRT.texture },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tAo;
        varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          float ao = mix(1.0, texture2D(tAo, vUv).r, 0.36);
          gl_FragColor = vec4(c.rgb * ao, c.a);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new FullScreenQuad(this.gtaoMat);
  }

  public syncCamera(camera: THREE.PerspectiveCamera) {
    this.gtaoMat.uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    this.gtaoMat.uniforms.uAspect.value = camera.aspect;
  }

  public setSize(width: number, height: number) {
    const hw = Math.max(1, Math.floor(width * 0.5));
    const hh = Math.max(1, Math.floor(height * 0.5));
    this.gtaoRT.setSize(hw, hh);
    this.denoiseRT.setSize(hw, hh);
    this.gtaoMat.uniforms.uHalfRes.value.set(hw, hh);
    this.denoiseMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ) {
    const depthTex = this.tDepth || readBuffer.depthTexture;
    this.gtaoMat.uniforms.tDepth.value = depthTex;
    this.denoiseMat.uniforms.tDepth.value = depthTex;
    this.compositeMat.uniforms.tDiffuse.value = readBuffer.texture;

    const prevTarget = renderer.getRenderTarget();

    this.quad.material = this.gtaoMat;
    renderer.setRenderTarget(this.gtaoRT);
    this.quad.render(renderer);

    this.quad.material = this.denoiseMat;
    renderer.setRenderTarget(this.denoiseRT);
    this.quad.render(renderer);

    this.quad.material = this.compositeMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);

    renderer.setRenderTarget(prevTarget);
  }

  public dispose() {
    this.gtaoRT.dispose();
    this.denoiseRT.dispose();
    this.gtaoMat.dispose();
    this.denoiseMat.dispose();
    this.compositeMat.dispose();
    this.quad.dispose();
  }
}

const EdgeMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlur: { value: 0.0 },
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
    uniform float uBlur;
    varying vec2 vUv;

    void main() {
      vec4 baseCol = texture2D(tDiffuse, vUv);
      if (uBlur <= 0.001) {
        gl_FragColor = baseCol;
        return;
      }

      // Keep car and center of road sharp; blur only outer screen edges above 60 mph
      vec2 radial = vUv - vec2(0.5, 0.46);
      float dist = length(radial * vec2(1.0, 0.85));
      float edgeMask = smoothstep(0.32, 0.78, dist);
      if (edgeMask <= 0.001) {
        gl_FragColor = baseCol;
        return;
      }

      vec2 stepVec = radial * uBlur * edgeMask * 0.14;
      vec3 accum = baseCol.rgb;
      for (int i = 1; i < 8; i++) {
        accum += texture2D(tDiffuse, clamp(vUv - stepVec * float(i), 0.001, 0.999)).rgb;
      }
      gl_FragColor = vec4(accum * 0.125, baseCol.a);
    }
  `,
};

export interface WorldCallbacks {
  onStopChange: (stop: RoadStop | null, progress: number) => void;
  onSpeedChange: (mph: number, direction: 'DRIVE' | 'REVERSE' | 'PARK') => void;
  onSelectStop: (stopId: string) => void;
  onCollision?: () => void;
  onCarReady?: () => void;
}

interface Landmark {
  stop: RoadStop;
  mesh: THREE.Group;
  hitMesh: THREE.Mesh;
}

interface NpcCar {
  group: THREE.Group;
  t: number;
  prevT: number;
  speed: number;
  baseLane: number;
  laneOffset: number;
  prevLaneOffset: number;
  laneVel: number;
  yieldFactor: number;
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
  private allWheels: THREE.Object3D[] = [];
  private taillights: THREE.Mesh[] = [];
  private ferrariTaillightMat: THREE.MeshStandardMaterial | null = null;
  private taillightPoolMat: THREE.MeshBasicMaterial | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gtaoPass: HalfResGtaoPass | null = null;
  private motionBlurPass!: ShaderPass;
  private qualityTier = 0; // 0=full, 1=no AO, 2=no bloom, 3=no blur
  private lastQualityDropTime = 0;
  private sunOffset = new THREE.Vector3(14, 15, -38);
  private readonly _sunLightDir = new THREE.Vector3();
  private readonly _sunRight = new THREE.Vector3();
  private readonly _sunUp = new THREE.Vector3();
  private readonly _snappedTarget = new THREE.Vector3();
  private currentPr = 1;
  private avgFrameMs = 16.6;
  private lastAdaptTime = 0;
  private landmarks: Landmark[] = [];
  private npcCars: NpcCar[] = [];
  private plazaShowCars: THREE.Group[] = [];
  private pedestrians: NpcPedestrian[] = [];
  private luciaMixer: THREE.AnimationMixer | null = null;
  private luciaSpot: THREE.Group | null = null;
  private luciaModel: THREE.Object3D | null = null;
  private luciaBasePos = new THREE.Vector3();
  private sunLight!: THREE.DirectionalLight;
  private sunTarget = new THREE.Object3D();
  private oceanMap!: THREE.Texture;
  private oceanBump!: THREE.Texture;
  private maxAniso = 1;
  private composer!: EffectComposer;
  private motionBlurAmount = 0;
  private paused = false;
  private debugEl: HTMLDivElement | null = null;
  private debugFrames = 0;
  private debugLastTime = 0;
  private debugFps = 0;
  private plazaGroup: THREE.Group | null = null;
  private contactShadowGeo: THREE.PlaneGeometry | null = null;
  private contactShadowMat: THREE.MeshBasicMaterial | null = null;
  private loadLuciaFn?: () => void;
  private loadPedestrianGlbsFn?: () => void;

  // Scratch vectors reused in animate() for zero per-frame allocations
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _tmpP = new THREE.Vector3();
  private readonly _tmpTan = new THREE.Vector3();
  private readonly _tmpRight = new THREE.Vector3();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpLook = new THREE.Vector3();
  private readonly _tmpNext = new THREE.Vector3();
  private readonly _tmpCamPos = new THREE.Vector3();
  private readonly _tmpCamLook = new THREE.Vector3();
  private readonly _camLookCurr = new THREE.Vector3();
  private camLookInit = false;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private readonly USE_GLB_WORLD = false;
  private readonly PLAYER_MIN_T = 0.21;
  private readonly PLAYER_MAX_T = 0.996;
  private readonly FIXED_DT = 1 / 60;

  private roadLength = 880;
  private simAccumulator = 0;
  private targetT = 0.22;
  private simT = 0.22;
  private prevSimT = 0.22;
  private currentT = 0.22;
  private velocity = 0;
  private prevMph = 0;
  private baseLaneOffset = 2.45;
  private simLaneOffset = 2.45;
  private prevSimLaneOffset = 2.45;
  private laneOffset = 2.45;
  private steerInput = 0;
  private activeStopId: string | null = 'hero';
  private focusSideYaw = 0;
  private reverseCamBlend = 0;
  private finaleOrbitAngle = 0;
  private callbacks: WorldCallbacks;
  private timer = new THREE.Timer();
  private rafId = 0;

  private downX = 0;
  private downY = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: WorldCallbacks) {
    this.callbacks = callbacks;

    const isLowEnd = window.innerWidth < 768;
    this.currentPr = this.maxPixelRatio();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.currentPr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = !isLowEnd;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      const dbg = document.createElement('div');
      dbg.id = 'debug-overlay';
      dbg.style.cssText =
        'position:fixed;top:4.2rem;left:0.75rem;z-index:9999;pointer-events:none;background:rgba(7,3,15,0.82);border:1px solid #00f0ff;border-radius:8px;padding:0.45rem 0.65rem;color:#00f0ff;font:600 12px/1.4 monospace;white-space:pre;';
      dbg.textContent = 'FPS: --\nCalls: --\nTris: --';
      document.body.appendChild(dbg);
      this.debugEl = dbg;
      this.debugLastTime = performance.now();
    }

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x3a1842, 0.0038);

    this.camera = new THREE.PerspectiveCamera(
      window.innerHeight > window.innerWidth ? 72 : 48,
      window.innerWidth / window.innerHeight,
      0.1,
      820
    );
    this.applyPhoneCameraOffset();

    const pr = this.renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(window.innerWidth * pr));
    const rtH = Math.max(1, Math.floor(window.innerHeight * pr));
    const depthTex1 = new THREE.DepthTexture(rtW, rtH);
    depthTex1.type = THREE.UnsignedShortType;
    const depthTex2 = new THREE.DepthTexture(rtW, rtH);
    depthTex2.type = THREE.UnsignedShortType;
    const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      depthTexture: depthTex1,
    });
    const qualityParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('quality') : null;
    const isLowQuality = qualityParam === 'low';
    const isHighQuality = qualityParam === 'high';

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.renderTarget2.depthTexture = depthTex2;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // Desktop only: half-resolution subtle denoised GTAO (phones use contact shadows only)
    if (!isLowEnd) {
      this.gtaoPass = new HalfResGtaoPass(rtW, rtH, this.camera);
      this.gtaoPass.enabled = !isLowQuality || isHighQuality;
      this.composer.addPass(this.gtaoPass);
    }

    this.motionBlurPass = new ShaderPass(EdgeMotionBlurShader);
    this.motionBlurPass.enabled = !isLowQuality || isHighQuality;
    this.composer.addPass(this.motionBlurPass);

    if (!isLowEnd) {
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(window.innerWidth * 0.5), Math.floor(window.innerHeight * 0.5)),
        0.26,
        0.42,
        0.88
      );
      this.bloomPass.enabled = !isLowQuality || isHighQuality;
      this.composer.addPass(this.bloomPass);
    }
    if (isLowQuality && !isHighQuality) {
      this.qualityTier = 3;
      this.renderer.shadowMap.enabled = false;
    }
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new SMAAPass());

    this.roadCurve = this.createRoadCurve();
    this.roadLength = this.roadCurve.getLength();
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
    this.spawnNpcPedestrians();

    window.addEventListener('resize', this.onResize);
    document.addEventListener('fullscreenchange', this.onResize);
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp);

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
            vec3 c = mix(vec3(1.0, 0.42, 0.35), vec3(0.24, 0.08, 0.36), smoothstep(-0.1, 0.35, h));
            c = mix(c, vec3(0.04, 0.02, 0.1), smoothstep(0.35, 0.9, h));
            gl_FragColor = vec4(c, 1.0);
          }
        `,
      })
    );
    // Bright sunset + golden sun disc in PMREM cubemap for realistic car paint & glass reflections
    const envSun = new THREE.Mesh(
      new THREE.SphereGeometry(8, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd2a6 })
    );
    envSun.position.set(12, 10, -35);
    envScene.add(envSky, envSun);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();

    // Load public/hdri/sunset.hdr for scene.environment (keeping sky shader as visible background)
    const hdrLoader = new HDRLoader();
    hdrLoader.load('/hdri/sunset.hdr', (hdrTex) => {
      const pmremHdri = new THREE.PMREMGenerator(this.renderer);
      pmremHdri.compileEquirectangularShader();
      this.scene.environment = pmremHdri.fromEquirectangular(hdrTex).texture;
      this.scene.environmentIntensity = 0.62;
      pmremHdri.dispose();

      const data = hdrTex.image?.data as Float32Array | Uint16Array | undefined;
      const w = hdrTex.image?.width ?? 0;
      const h = hdrTex.image?.height ?? 0;
      if (data && w > 0 && h > 0) {
        let bestLum = -1;
        let bestU = 0.5;
        let bestV = 0.35;
        for (let y = 0; y < h; y += 4) {
          for (let x = 0; x < w; x += 4) {
            const idx = (y * w + x) * 4;
            const lum =
              0.2126 * Number(data[idx]) +
              0.7152 * Number(data[idx + 1]) +
              0.0722 * Number(data[idx + 2]);
            if (lum > bestLum) {
              bestLum = lum;
              bestU = x / w;
              bestV = y / h;
            }
          }
        }
        const phi = bestV * Math.PI;
        const theta = (bestU - 0.5) * Math.PI * 2;
        const sx = -Math.sin(phi) * Math.sin(theta);
        const sy = Math.max(0.24, Math.min(0.45, Math.cos(phi)));
        const sz = -Math.sin(phi) * Math.cos(theta);
        this.sunOffset.set(sx, sy, sz).normalize().multiplyScalar(42);
      }
      hdrTex.dispose();
    });

    // Soft sky-ground fill; HDRI provides main ambient reflections
    const hemi = new THREE.HemisphereLight(0xd9b8a8, 0x24163d, 0.35);
    this.scene.add(hemi);

    // One warm low golden-hour sun matching the sky
    this.sunLight = new THREE.DirectionalLight(0xff9e68, 1.85);
    this.sunLight.position.copy(this.sunOffset);
    this.sunLight.target = this.sunTarget;
    this.scene.add(this.sunLight, this.sunTarget);

    if (window.innerWidth >= 768) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.near = 2;
      this.sunLight.shadow.camera.far = 110;
      const d = 18;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.02;
    }
  }

  private configureTex<T extends THREE.Texture>(tex: T, rx: number, ry: number): T {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = this.maxAniso;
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
    ctx.fillStyle = 'rgba(242, 244, 250, 0.88)';
    ctx.fillRect(14, 0, 7, 512);
    ctx.fillRect(491, 0, 7, 512);

    // Double yellow center divider
    ctx.fillStyle = '#eab308';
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

    ctx.fillStyle = '#3b3645';
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#909090';
    bctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 45 + Math.floor(Math.random() * 35);
      ctx.fillStyle = `rgba(${v},${v},${v + 6},0.22)`;
      ctx.fillRect(x, y, 2, 2);
    }

    ctx.strokeStyle = 'rgba(15, 12, 22, 0.7)';
    ctx.lineWidth = 4;
    bctx.strokeStyle = '#303030';
    bctx.lineWidth = 5;

    for (let y = 0; y < 512; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(512, y);
      bctx.stroke();
    }
    for (let x = 0; x < 512; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, 512);
      bctx.stroke();
    }

    return {
      map: this.configureTex(new THREE.CanvasTexture(c), 1, 55),
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1, 55),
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
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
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

          // Sun disc + atmospheric corona (compact disc & gentle glow so horizon stays crisp)
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.68, 0.38) * pow(sunDot, 28.0) * 0.24;
          col += vec3(1.0, 0.92, 0.75) * smoothstep(0.9988, 0.9994, sunDot) * 0.85;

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
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    const texLoader = new THREE.TextureLoader();

    // Real web grass terrain texture (natural dark-olive coastal ground)
    const grassTex = this.configureTex(texLoader.load('/textures/grass.jpg'), 110, 110);
    grassTex.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshStandardMaterial({
        map: grassTex,
        color: 0x526650,
        roughness: 0.92,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0.0, -360);
    this.scene.add(ground);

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

    // Dry beach sand strip from x = +14 to x = +40 (sits cleanly above ocean at y = 0.02)
    const sandTex = this.configureTex(texLoader.load('/textures/sand.jpg'), 4, 85);
    sandTex.colorSpace = THREE.SRGBColorSpace;
    const sand = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 1400),
      new THREE.MeshStandardMaterial({ map: sandTex, color: 0xe6c8a2, roughness: 0.94 })
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(27, 0.02, -360);
    this.scene.add(sand);

    // Scenic Waterfront Finale Plaza at the end of the highway (z = -420)
    const endPt = this.roadCurve.getPointAt(1.0);
    const plaza = new THREE.Group();
    plaza.position.copy(endPt);
    this.plazaGroup = plaza;

    const plazaPad = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 18, 0.06, 32),
      new THREE.MeshStandardMaterial({ color: 0x262133, roughness: 0.75 })
    );
    plazaPad.receiveShadow = true;
    plazaPad.position.y = 0.025;
    plaza.add(plazaPad);

    const plazaRing = new THREE.Mesh(
      new THREE.RingGeometry(15.2, 16.0, 32),
      new THREE.MeshBasicMaterial({ color: 0xff2e93, side: THREE.DoubleSide })
    );
    plazaRing.rotation.x = -Math.PI / 2;
    plazaRing.position.y = 0.065;
    plaza.add(plazaRing);

    // Glowing center spotlight disc placed directly at the car's final stopping point
    const finalCarPt = this.roadCurve.getPointAt(this.PLAYER_MAX_T);
    const spotRing = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 3.6, 32),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, side: THREE.DoubleSide })
    );
    spotRing.rotation.x = -Math.PI / 2;
    spotRing.position.set(finalCarPt.x, 0.07, finalCarPt.z);
    this.scene.add(spotRing);

    // Lucia waiting for Jason right beside the center spotlight in the plaza
    const luciaSpot = new THREE.Group();
    this.luciaBasePos.set(finalCarPt.x + 2.8, 0.06, finalCarPt.z - 1.2);
    luciaSpot.position.copy(this.luciaBasePos);
    luciaSpot.lookAt(finalCarPt.x, 0.06, finalCarPt.z + 4);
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

    this.loadLuciaFn = () => {
      const luciaLoader = new GLTFLoader();
      const draco = new DRACOLoader();
      draco.setDecoderPath('/draco/');
      luciaLoader.setDRACOLoader(draco);

      luciaLoader.load('/models/gta_6_lucia.glb', (gltf) => {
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
        this.scheduleWarmUp();

        const idleClip =
          gltf.animations.find((a) => a.name.toLowerCase().includes('idle')) || gltf.animations[0];
        if (idleClip) {
          this.luciaMixer = new THREE.AnimationMixer(luciaModel);
          const action = this.luciaMixer.clipAction(idleClip);
          action.timeScale = idleClip.name.toLowerCase().includes('idle') ? 1.0 : 0.65;
          action.play();
        }
      });
    };

    // Overhead Finale Gantry Archway at the plaza entrance (z = +14, well before the parking stall)
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x161026, metalness: 0.8, roughness: 0.3 });
    const gL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8.5, 0.8), gantryMat);
    gL.position.set(-9.5, 4.25, 14);
    const gR = gL.clone();
    gR.position.x = 9.5;
    const gTop = new THREE.Mesh(new THREE.BoxGeometry(20.2, 1.4, 1.0), gantryMat);
    gTop.position.set(0, 8.2, 14);

    const neonBar = new THREE.Mesh(
      new THREE.BoxGeometry(19.0, 0.25, 1.08),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff })
    );
    neonBar.position.set(0, 7.5, 14);

    // Seawall / overlook barrier with neon rail at the far end of the plaza
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(28, 1.1, 0.8),
      new THREE.MeshStandardMaterial({ color: 0x332c44, roughness: 0.8 })
    );
    wall.position.set(0, 0.55, -16.5);
    const wallNeon = new THREE.Mesh(
      new THREE.BoxGeometry(28.2, 0.14, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xff2e93 })
    );
    wallNeon.position.set(0, 1.15, -16.5);

    // Gantry overhead sign banner
    const gSignTex = this.createSignTexture('TECHFIESTA 26-27', 'LEONIDA WATERFRONT FINALE', '#00f0ff');
    const gSign = new THREE.Mesh(
      new THREE.PlaneGeometry(14.5, 2.8),
      new THREE.MeshBasicMaterial({ map: gSignTex, side: THREE.DoubleSide })
    );
    gSign.position.set(0, 8.2, 13.4);

    // Check-in / Stage Booth on the left side of the plaza
    const booth = new THREE.Group();
    booth.position.set(-10.5, 0, -4.5);
    booth.rotation.y = 0.45;
    const boothBase = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 3.6, 3.2),
      new THREE.MeshStandardMaterial({ color: 0x1a122b, metalness: 0.5, roughness: 0.4 })
    );
    boothBase.position.y = 1.8;
    const boothScreenTex = this.createSignTexture('JOIN THE HEIST', 'REGISTRATION DESK • FREE ENTRY', '#ff2e93');
    const boothScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(5.8, 2.6),
      new THREE.MeshBasicMaterial({ map: boothScreenTex })
    );
    boothScreen.position.set(0, 2.0, 1.62);
    booth.add(boothBase, boothScreen);

    // Ring the plaza with instanced palm trees & glowing bollards
    const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2720, roughness: 0.9 });
    const pLeafMat = new THREE.MeshStandardMaterial({ color: 0x1d4a32, roughness: 0.58 });
    const pTrunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 6.2, 6);
    const pFrondGeo = new THREE.ConeGeometry(0.6, 3.0, 4);
    const bollardGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.0, 8);
    const bollardCapGeo = new THREE.BoxGeometry(0.26, 0.12, 0.26);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0x1f1930, roughness: 0.4 });
    const bollardCapMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });

    const bollardMatrices: THREE.Matrix4[] = [];
    const capMatrices: THREE.Matrix4[] = [];
    const pTrunkMatrices: THREE.Matrix4[] = [];
    const pFrondMatrices: THREE.Matrix4[] = [];
    const pDummy = new THREE.Object3D();

    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      if (Math.cos(ang) > -0.2 && Math.sin(ang) > 0.45) continue; // Keep entrance open
      const px = Math.cos(ang) * 15.8;
      const pz = Math.sin(ang) * 15.8;

      pDummy.position.set(px, 0.5, pz);
      pDummy.rotation.set(0, 0, 0);
      pDummy.scale.set(1, 1, 1);
      pDummy.updateMatrix();
      bollardMatrices.push(pDummy.matrix.clone());

      pDummy.position.set(px, 1.05, pz);
      pDummy.updateMatrix();
      capMatrices.push(pDummy.matrix.clone());

      if (a % 2 === 0) {
        pDummy.position.set(px * 1.12, 3.1, pz * 1.12);
        pDummy.rotation.set(0, 0, 0);
        pDummy.updateMatrix();
        pTrunkMatrices.push(pDummy.matrix.clone());

        for (let f = 0; f < 5; f++) {
          pDummy.position.set(px * 1.12, 6.0, pz * 1.12);
          pDummy.rotation.set(0, (f / 5) * Math.PI * 2, Math.PI / 2.4);
          pDummy.updateMatrix();
          pFrondMatrices.push(pDummy.matrix.clone());
        }
      }
    }

    const addPlazaInst = (geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[]) => {
      if (mats.length === 0) return;
      const im = new THREE.InstancedMesh(geo, mat, mats.length);
      mats.forEach((m, idx) => im.setMatrixAt(idx, m));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      plaza.add(im);
    };
    addPlazaInst(bollardGeo, bollardMat, bollardMatrices);
    addPlazaInst(bollardCapGeo, bollardCapMat, capMatrices);
    addPlazaInst(pTrunkGeo, pTrunkMat, pTrunkMatrices);
    addPlazaInst(pFrondGeo, pLeafMat, pFrondMatrices);

    // Create 3 show-car slots in the plaza (populated with ferrari.glb once loaded)
    const showCarPositions: [number, number, number][] = [
      [-6.5, -10.5, 0.55],
      [7.8, -9.8, -0.65],
      [-11.2, 2.2, 1.15],
    ];
    showCarPositions.forEach(([sx, sz, srot]) => {
      const slot = new THREE.Group();
      slot.position.set(sx, 0.05, sz);
      slot.rotation.y = srot;
      plaza.add(slot);
      this.plazaShowCars.push(slot);
    });

    plaza.add(gL, gR, gTop, neonBar, gSign, wall, wallNeon, booth);
    this.scene.add(plaza);
  }

  private buildRoadAndSidewalks() {
    const segments = 380;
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
    const asphaltDiff = this.configureTex(texLoader.load('/textures/highway-asphalt.jpg'), 3.5, 160);
    asphaltDiff.colorSpace = THREE.SRGBColorSpace;
    const asphaltNm = this.configureTex(texLoader.load('/textures/asphalt-nm.jpg'), 3.5, 160);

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
        normalScale: new THREE.Vector2(1.0, 1.0),
        color: 0x767682,
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    roadMesh.receiveShadow = true;
    roadMesh.position.y = 0.015;
    this.scene.add(roadMesh);

    // Painted white dashed lane markings & zebra crosswalks (chunked InstancedMesh)
    const dashGeo = new THREE.PlaneGeometry(0.18, 2.6);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.85 });
    const dashItems: { chunk: number; matrix: THREE.Matrix4 }[] = [];
    const rDummy = new THREE.Object3D();

    for (let i = 4; i < 156; i += 2) {
      const t = i / 160;
      const chunk = Math.min(7, Math.floor(t * 8));
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, this._up).normalize();
      const yaw = Math.atan2(tan.x, tan.z);
      [-2.75, 2.75].forEach((laneOff) => {
        rDummy.position.copy(p).addScaledVector(right, laneOff);
        rDummy.position.y = 0.028;
        rDummy.rotation.set(-Math.PI / 2, 0, yaw);
        rDummy.scale.set(1, 1, 1);
        rDummy.updateMatrix();
        dashItems.push({ chunk, matrix: rDummy.matrix.clone() });
      });
    }
    this.addChunkedInstances(dashGeo, dashMat, dashItems);

    const crosswalkGeo = new THREE.PlaneGeometry(0.55, 2.4);
    const crosswalkMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.82 });
    const cwItems: { chunk: number; matrix: THREE.Matrix4 }[] = [];
    [0.18, 0.36, 0.54, 0.72, 0.88].forEach((ct) => {
      const chunk = Math.min(7, Math.floor(ct * 8));
      const p = this.roadCurve.getPointAt(ct);
      const tan = this.roadCurve.getTangentAt(ct).normalize();
      const right = new THREE.Vector3().crossVectors(tan, this._up).normalize();
      const yaw = Math.atan2(tan.x, tan.z);
      for (let s = -4.2; s <= 4.2; s += 1.2) {
        if (Math.abs(s) < 0.7) continue;
        rDummy.position.copy(p).addScaledVector(right, s);
        rDummy.position.y = 0.029;
        rDummy.rotation.set(-Math.PI / 2, 0, yaw);
        rDummy.scale.set(1, 1, 1);
        rDummy.updateMatrix();
        cwItems.push({ chunk, matrix: rDummy.matrix.clone() });
      }
    });
    this.addChunkedInstances(crosswalkGeo, crosswalkMat, cwItems);

    // Crisp double-yellow center divider + white shoulder edge lines along the curve
    const centerLinePts: THREE.Vector3[] = [];
    const leftEdgePts: THREE.Vector3[] = [];
    const rightEdgePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      centerLinePts.push(new THREE.Vector3(p.x, 0.032, p.z));
      leftEdgePts.push(p.clone().addScaledVector(right, -5.35).setY(0.032));
      rightEdgePts.push(p.clone().addScaledVector(right, 5.35).setY(0.032));
    }
    const centerTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(centerLinePts), 160, 0.08, 4, false),
      new THREE.MeshBasicMaterial({ color: 0xeab308 })
    );
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const leftEdgeTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftEdgePts), 160, 0.07, 4, false),
      edgeMat
    );
    const rightEdgeTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightEdgePts), 160, 0.07, 4, false),
      edgeMat
    );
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
        bumpScale: 0.08,
        roughness: 0.85,
      })
    );
    swMesh.receiveShadow = true;
    this.scene.add(swMesh);
  }

  private createBuildingPBR(accentHex: string): {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;

    const r = document.createElement('canvas');
    r.width = 256;
    r.height = 512;
    const rctx = r.getContext('2d')!;

    ctx.fillStyle = '#151221';
    ctx.fillRect(0, 0, 256, 512);
    rctx.fillStyle = '#b0b0b0';
    rctx.fillRect(0, 0, 256, 512);

    for (let y = 16; y < 496; y += 26) {
      for (let x = 14; x < 242; x += 28) {
        rctx.fillStyle = '#202020'; // Glass panes are glossy
        rctx.fillRect(x, y, 18, 16);

        if (Math.random() > 0.34) {
          ctx.fillStyle = Math.random() > 0.84 ? accentHex : '#ffd7a8';
          ctx.globalAlpha = 0.4 + Math.random() * 0.55;
          ctx.fillRect(x, y, 18, 16);
        } else {
          ctx.fillStyle = '#0b1324';
          ctx.globalAlpha = 0.9;
          ctx.fillRect(x, y, 18, 16);
        }
      }
    }
    ctx.globalAlpha = 1;
    return {
      map: this.configureTex(new THREE.CanvasTexture(c), 1, 1),
      roughnessMap: this.configureTex(new THREE.CanvasTexture(r), 1, 1),
    };
  }

  private addChunkedInstances(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    items: { chunk: number; matrix: THREE.Matrix4; color?: number }[],
    parent: THREE.Object3D = this.scene
  ) {
    if (items.length === 0) return;
    const buckets: { matrix: THREE.Matrix4; color?: number }[][] = Array.from({ length: 8 }, () => []);
    for (const item of items) {
      buckets[Math.max(0, Math.min(7, item.chunk))].push(item);
    }
    const tmpColor = new THREE.Color();
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      const im = new THREE.InstancedMesh(geo, mat, bucket.length);
      for (let i = 0; i < bucket.length; i++) {
        im.setMatrixAt(i, bucket[i].matrix);
        if (bucket[i].color !== undefined) {
          im.setColorAt(i, tmpColor.setHex(bucket[i].color!));
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      parent.add(im);
    }
  }

  private createPalmBarkTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const b = document.createElement('canvas');
    b.width = 128;
    b.height = 256;
    const bctx = b.getContext('2d')!;

    ctx.fillStyle = '#4e3629';
    ctx.fillRect(0, 0, 128, 256);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 128, 256);

    for (let y = 0; y < 256; y += 10) {
      ctx.fillStyle = y % 20 === 0 ? '#684a39' : '#3a271d';
      ctx.fillRect(0, y, 128, 6);
      ctx.fillStyle = '#251710';
      ctx.fillRect(0, y + 6, 128, 3);
      bctx.fillStyle = '#c8c8c8';
      bctx.fillRect(0, y, 128, 5);
      bctx.fillStyle = '#383838';
      bctx.fillRect(0, y + 6, 128, 3);
    }
    return {
      map: this.configureTex(new THREE.CanvasTexture(c), 1, 6),
      bumpMap: this.configureTex(new THREE.CanvasTexture(b), 1, 6),
    };
  }

  private createPalmLeafTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    // Central stem (rachis)
    ctx.strokeStyle = '#3f6a34';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(128, 252);
    ctx.lineTo(128, 8);
    ctx.stroke();

    // Pinnate leaflets
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      const y = 242 - t * 224;
      const span = Math.sin(Math.pow(t, 0.75) * Math.PI) * 108 + 14;
      const droop = 10 + t * 14;
      [-1, 1].forEach((side) => {
        ctx.fillStyle = i % 2 === 0 ? '#27633b' : '#327846';
        ctx.beginPath();
        ctx.moveTo(128, y);
        ctx.quadraticCurveTo(128 + side * span * 0.55, y - droop * 0.5, 128 + side * span, y - droop);
        ctx.quadraticCurveTo(128 + side * span * 0.5, y - droop * 0.2 + 5, 128, y + 5);
        ctx.closePath();
        ctx.fill();
      });
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createCurvedPalmTrunkGeo(): THREE.BufferGeometry {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.28, 3.2, 0.08),
      new THREE.Vector3(0.75, 6.4, 0.14)
    );
    const geo = new THREE.TubeGeometry(curve, 8, 0.18, 7, false);
    const pos = geo.attributes.position;
    const center = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = THREE.MathUtils.clamp(y / 6.4, 0, 1);
      curve.getPointAt(t, center);
      const taper = THREE.MathUtils.lerp(1.28, 0.56, t);
      pos.setX(i, center.x + (pos.getX(i) - center.x) * taper);
      pos.setZ(i, center.z + (pos.getZ(i) - center.z) * taper);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private createCurvedPalmFrondGeo(): THREE.BufferGeometry {
    const geo = new THREE.PlaneGeometry(1.4, 3.4, 3, 6);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, 1.7); // Base at origin, extending along +Z
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const u = THREE.MathUtils.clamp(z / 3.4, 0, 1);
      const archY = 0.42 * u - 1.15 * u * u - Math.abs(x) * 0.22;
      pos.setY(i, archY);
    }
    geo.computeVertexNormals();
    return geo;
  }

  private buildPalmsAndCity() {
    const barkPBR = this.createPalmBarkTextures();
    barkPBR.map.colorSpace = THREE.SRGBColorSpace;
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkPBR.map,
      bumpMap: barkPBR.bumpMap,
      bumpScale: 0.18,
      roughness: 0.9,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      map: this.createPalmLeafTexture(),
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.62,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x30303e, metalness: 0.85, roughness: 0.25 });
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
    const cityPaintColors = [0xd9b8bf, 0xaebfc6, 0xd8cba6, 0xbdb3c6, 0xd6bda0, 0xb3c2b1];

    // Shared materials (created once, zero allocation inside loops)
    const brickMat = new THREE.MeshStandardMaterial({ map: brickTex, color: 0xb09696, roughness: 0.85 });
    const stuccoWhiteMat = new THREE.MeshStandardMaterial({ map: stuccoTex, color: 0xffffff, roughness: 0.75 });
    const bldgCyanMat = new THREE.MeshStandardMaterial({ map: bldgCyan.map, roughnessMap: bldgCyan.roughnessMap, metalness: 0.55 });
    const bldgPinkMat = new THREE.MeshStandardMaterial({ map: bldgPink.map, roughnessMap: bldgPink.roughnessMap, metalness: 0.55 });
    const woodDeckMat = new THREE.MeshStandardMaterial({ map: woodDeckTex, roughness: 0.84 });
    const ledgeMat = new THREE.MeshStandardMaterial({ color: 0xe2dcf0, roughness: 0.65, metalness: 0.12 });
    const glassBandMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0xffcf8b,
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.62,
    });
    const whiteBasicMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const umbrellaTopMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const towerRoofMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 });

    // Additive light-pool decal material for streetlamps & shop windows
    const poolCanvas = document.createElement('canvas');
    poolCanvas.width = 128;
    poolCanvas.height = 128;
    const pctx = poolCanvas.getContext('2d')!;
    const pGrad = pctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    pGrad.addColorStop(0, 'rgba(255, 224, 165, 0.85)');
    pGrad.addColorStop(0.45, 'rgba(255, 178, 108, 0.32)');
    pGrad.addColorStop(1, 'rgba(255, 130, 80, 0)');
    pctx.fillStyle = pGrad;
    pctx.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(poolCanvas);
    poolTex.colorSpace = THREE.SRGBColorSpace;
    const roadPoolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      color: 0xffd296,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const roadPoolGeo = new THREE.PlaneGeometry(1, 1);
    roadPoolGeo.rotateX(-Math.PI / 2);

    const trunkGeo = this.createCurvedPalmTrunkGeo();
    const frondGeo = this.createCurvedPalmFrondGeo();
    const postGeo = new THREE.CylinderGeometry(0.07, 0.1, 5.4, 5);
    const armGeo = new THREE.BoxGeometry(1.5, 0.08, 0.08);
    const bulbGeo = new THREE.BoxGeometry(0.38, 0.09, 0.18);
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const cornerCylGeo = new THREE.CylinderGeometry(0.45, 0.45, 1, 8);

    const pastelColors = [0xc98f9f, 0x8fb0bd, 0xd5c493, 0xa99fbd, 0xcf9f7c];
    const umbrellaPoleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6);
    const umbrellaTopGeo = new THREE.ConeGeometry(1.6, 0.65, 8);
    const towerBaseGeo = new THREE.BoxGeometry(2.6, 2.2, 2.6);
    const towerRoofGeo = new THREE.ConeGeometry(2.2, 1.1, 4);

    // Crossed-quad halo geometry for instanced streetlight glow
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gctx = glowCanvas.getContext('2d')!;
    const gGrad = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gGrad.addColorStop(0, 'rgba(255, 224, 165, 0.95)');
    gGrad.addColorStop(0.4, 'rgba(255, 160, 100, 0.35)');
    gGrad.addColorStop(1, 'rgba(255, 120, 80, 0)');
    gctx.fillStyle = gGrad;
    gctx.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    const haloMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const haloGeo = new THREE.PlaneGeometry(3.2, 3.2);

    type InstItem = { chunk: number; matrix: THREE.Matrix4; color?: number };
    const trunkItems: InstItem[] = [];
    const frondItems: InstItem[] = [];
    const postItems: InstItem[] = [];
    const armItems: InstItem[] = [];
    const bulbItems: InstItem[] = [];
    const haloItems: InstItem[] = [];
    const brickItems: InstItem[] = [];
    const stuccoItems: InstItem[] = [];
    const cyanItems: InstItem[] = [];
    const pinkItems: InstItem[] = [];
    const crownItems: InstItem[] = [];
    const glassItems: InstItem[] = [];
    const neonItems: InstItem[] = [];
    const ledgeItems: InstItem[] = [];
    const cornerItems: InstItem[] = [];
    const umbPoleItems: InstItem[] = [];
    const umbTopItems: InstItem[] = [];
    const roadPoolItems: InstItem[] = [];
    const towerBaseItems: InstItem[] = [];
    const towerRoofItems: InstItem[] = [];
    const woodBoxItems: InstItem[] = [];

    const palmGroup = new THREE.Object3D();
    const childDummy = new THREE.Object3D();
    palmGroup.add(childDummy);
    const boxDummy = new THREE.Object3D();
    const lookTarget = new THREE.Vector3();

    for (let i = 2; i < 86; i++) {
      const t = i / 88;
      const chunk = Math.min(7, Math.floor(t * 8));
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, this._up).normalize();

      [-1, 1].forEach((dir) => {
        // Curved ringed palm trunk + 6 arched pinnate fronds
        palmGroup.position.copy(p).addScaledVector(right, dir * (8.4 + Math.random() * 1.2));
        palmGroup.rotation.set(0, dir > 0 ? 0.25 : Math.PI - 0.25, 0);
        palmGroup.scale.setScalar(0.85 + Math.random() * 0.35);
        palmGroup.updateMatrixWorld(true);

        childDummy.position.set(0, 0, 0);
        childDummy.rotation.set(0, 0, 0);
        childDummy.scale.set(1, 1, 1);
        childDummy.updateMatrixWorld();
        trunkItems.push({ chunk, matrix: childDummy.matrixWorld.clone() });

        for (let f = 0; f < 6; f++) {
          childDummy.position.set(0.75, 6.32, 0.14);
          childDummy.rotation.set(0, (f / 6) * Math.PI * 2 + (i % 3) * 0.2, 0);
          childDummy.updateMatrixWorld();
          frondItems.push({ chunk, matrix: childDummy.matrixWorld.clone() });
        }

        // Streetlamps
        if (i % 4 === 0) {
          const lp = p.clone().addScaledVector(right, dir * 6.3);
          boxDummy.rotation.set(0, 0, 0);
          boxDummy.scale.set(1, 1, 1);

          boxDummy.position.set(lp.x, 2.7, lp.z);
          boxDummy.updateMatrix();
          postItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(lp.x - dir * 0.65, 5.35, lp.z);
          boxDummy.updateMatrix();
          armItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(lp.x - dir * 1.2, 5.28, lp.z);
          boxDummy.updateMatrix();
          bulbItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(lp.x - dir * 1.2, 5.15, lp.z);
          boxDummy.updateMatrix();
          haloItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          // Additive warm light pool on the road/sidewalk beneath streetlamp
          boxDummy.position.set(lp.x - dir * 2.2, 0.036, lp.z);
          boxDummy.scale.set(7.5, 1, 7.5);
          boxDummy.updateMatrix();
          roadPoolItems.push({ chunk, matrix: boxDummy.matrix.clone() });
        }

        // Art-Deco Skyscrapers (rounded corners, floor ledges, parapets, balconies)
        if (!this.USE_GLB_WORLD && i % 2 === 0 && dir === -1) {
          const h = 20 + Math.random() * 42;
          const w = 7.5 + Math.random() * 8;
          const useBrick = i % 6 === 0;
          const useStucco = i % 6 === 2;
          const paintHex = cityPaintColors[i % cityPaintColors.length];
          const bPos = p.clone().addScaledVector(right, -(24 + Math.random() * 24));

          boxDummy.position.set(bPos.x, h / 2 - 0.1, bPos.z);
          boxDummy.rotation.set(0, 0, 0);
          boxDummy.scale.set(w, h, w);
          boxDummy.updateMatrix();

          if (useBrick) brickItems.push({ chunk, matrix: boxDummy.matrix.clone() });
          else if (useStucco) stuccoItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: paintHex });
          else if (Math.random() > 0.5) cyanItems.push({ chunk, matrix: boxDummy.matrix.clone() });
          else pinkItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          // Rounded Art-Deco corner pilasters
          const cw = w * 0.48;
          [
            [-cw, -cw],
            [cw, -cw],
            [-cw, cw],
            [cw, cw],
          ].forEach(([cx, cz]) => {
            boxDummy.position.set(bPos.x + cx, h / 2, bPos.z + cz);
            boxDummy.scale.set(1.0, h, 1.0);
            boxDummy.updateMatrix();
            cornerItems.push({ chunk, matrix: boxDummy.matrix.clone() });
          });

          // Horizontal floor ledges + balconies facing the boulevard
          for (let ly = 8; ly < h - 3; ly += 8) {
            boxDummy.position.set(bPos.x, ly, bPos.z);
            boxDummy.scale.set(w + 0.55, 0.38, w + 0.55);
            boxDummy.updateMatrix();
            ledgeItems.push({ chunk, matrix: boxDummy.matrix.clone() });

            // Protruding balcony on road-facing side
            boxDummy.position.set(bPos.x + w * 0.5 + 0.65, ly + 0.35, bPos.z);
            boxDummy.scale.set(1.3, 0.85, w * 0.55);
            boxDummy.updateMatrix();
            ledgeItems.push({ chunk, matrix: boxDummy.matrix.clone() });
          }

          // Top parapet + stepped Art-Deco crown
          boxDummy.position.set(bPos.x, h + 0.25, bPos.z);
          boxDummy.scale.set(w + 0.8, 0.6, w + 0.8);
          boxDummy.updateMatrix();
          ledgeItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(bPos.x, h + 1.4, bPos.z);
          boxDummy.scale.set(w * 0.66, 2.2, w * 0.66);
          boxDummy.updateMatrix();
          crownItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(bPos.x, h + 2.9, bPos.z);
          boxDummy.scale.set(w * 0.36, 1.4, w * 0.36);
          boxDummy.updateMatrix();
          crownItems.push({ chunk, matrix: boxDummy.matrix.clone() });
        }

        // Street-level Miami Art-Deco storefronts (with rounded corners, cornice ledge, & window grid)
        if (!this.USE_GLB_WORLD && dir === -1 && i % 3 === 0) {
          const pastel = pastelColors[i % pastelColors.length];
          const sh = 5.5 + (i % 4) * 1.4;
          const sPos = p.clone().addScaledVector(right, -15.5);
          lookTarget.copy(p).addScaledVector(tan, 5);

          boxDummy.position.set(sPos.x, sh / 2, sPos.z);
          boxDummy.lookAt(lookTarget.x, sh / 2, lookTarget.z);
          boxDummy.scale.set(6.5, sh, 8.2);
          boxDummy.updateMatrix();
          stuccoItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: pastel });

          // Storefront cornice ledge & parapet
          boxDummy.position.set(sPos.x, sh + 0.18, sPos.z);
          boxDummy.scale.set(7.0, 0.36, 8.7);
          boxDummy.updateMatrix();
          ledgeItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          // Upper + lower window grid bands
          boxDummy.position.set(sPos.x, 1.55, sPos.z);
          boxDummy.scale.set(6.62, 1.75, 6.4);
          boxDummy.updateMatrix();
          glassItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          if (sh > 6.5) {
            boxDummy.position.set(sPos.x, 4.4, sPos.z);
            boxDummy.scale.set(6.62, 1.25, 6.2);
            boxDummy.updateMatrix();
            glassItems.push({ chunk, matrix: boxDummy.matrix.clone() });
          }

          boxDummy.position.set(sPos.x, sh - 0.18, sPos.z);
          boxDummy.scale.set(6.6, 0.24, 8.3);
          boxDummy.updateMatrix();
          neonItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: pastel });

          // Additive warm shop-window spill pool on sidewalk/road
          boxDummy.position.set(sPos.x + 4.4, 0.037, sPos.z);
          boxDummy.scale.set(5.5, 1, 8.0);
          boxDummy.updateMatrix();
          roadPoolItems.push({ chunk, matrix: boxDummy.matrix.clone() });
        }

        // Beach umbrellas
        if (dir === 1 && i % 2 === 0) {
          const umbColor = pastelColors[i % pastelColors.length];
          const sandX = Math.min(33, Math.max(p.x + 12, 20 + (i % 3) * 3.0));
          boxDummy.rotation.set(0, 0, 0);
          boxDummy.scale.set(1, 1, 1);

          boxDummy.position.set(sandX, 1.17, p.z);
          boxDummy.updateMatrix();
          umbPoleItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(sandX, 2.27, p.z);
          boxDummy.updateMatrix();
          umbTopItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: umbColor });
        }

        // Lifeguard towers
        if (dir === 1 && i % 12 === 0) {
          const tx = Math.min(32, Math.max(p.x + 13, 25));
          boxDummy.rotation.set(0, 0, 0);

          boxDummy.position.set(tx, 0.62, p.z);
          boxDummy.scale.set(2.2, 1.2, 2.2);
          boxDummy.updateMatrix();
          woodBoxItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(tx, 2.12, p.z);
          boxDummy.scale.set(1, 1, 1);
          boxDummy.updateMatrix();
          towerBaseItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: pastelColors[(i + 1) % pastelColors.length] });

          boxDummy.position.set(tx, 3.72, p.z);
          boxDummy.rotation.set(0, Math.PI / 4, 0);
          boxDummy.updateMatrix();
          towerRoofItems.push({ chunk, matrix: boxDummy.matrix.clone() });
        }

        // Seashore boardwalk cafes & pastel oceanfront resorts
        if (dir === 1 && i % 9 === 0) {
          const beachX = Math.min(31.5, Math.max(p.x + 14.5, 25.5));
          const resortColor = cityPaintColors[(i + 2) % cityPaintColors.length];
          const isHotel = i % 18 === 0;
          const rh = isHotel ? 8.5 + (i % 3) * 2.2 : 3.8;
          const rw = isHotel ? 6.8 : 5.2;
          const rd = isHotel ? 9.5 : 6.4;
          boxDummy.rotation.set(0, 0, 0);

          boxDummy.position.set(beachX, 0.19, p.z);
          boxDummy.scale.set(rw + 1.4, 0.35, rd + 1.4);
          boxDummy.updateMatrix();
          woodBoxItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(beachX, 0.37 + rh / 2, p.z);
          boxDummy.scale.set(rw, rh, rd);
          boxDummy.updateMatrix();
          stuccoItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: resortColor });

          boxDummy.position.set(beachX, (isHotel ? rh * 0.56 : 2.1) + 0.02, p.z);
          boxDummy.scale.set(rw + 0.12, isHotel ? 3.2 : 1.4, rd * 0.74);
          boxDummy.updateMatrix();
          glassItems.push({ chunk, matrix: boxDummy.matrix.clone() });

          boxDummy.position.set(beachX, 0.37 + rh, p.z);
          boxDummy.scale.set(rw + 0.4, 0.28, rd + 0.4);
          boxDummy.updateMatrix();
          neonItems.push({ chunk, matrix: boxDummy.matrix.clone(), color: pastelColors[(i + 3) % pastelColors.length] });
        }
      });
    }

    this.addChunkedInstances(trunkGeo, trunkMat, trunkItems);
    this.addChunkedInstances(frondGeo, leafMat, frondItems);
    this.addChunkedInstances(postGeo, poleMat, postItems);
    this.addChunkedInstances(armGeo, poleMat, armItems);
    this.addChunkedInstances(bulbGeo, bulbMat, bulbItems);
    this.addChunkedInstances(haloGeo, haloMat, haloItems);
    this.addChunkedInstances(unitBoxGeo, brickMat, brickItems);
    this.addChunkedInstances(unitBoxGeo, stuccoWhiteMat, stuccoItems);
    this.addChunkedInstances(unitBoxGeo, bldgCyanMat, cyanItems);
    this.addChunkedInstances(unitBoxGeo, bldgPinkMat, pinkItems);
    this.addChunkedInstances(unitBoxGeo, poleMat, crownItems);
    this.addChunkedInstances(unitBoxGeo, glassBandMat, glassItems);
    this.addChunkedInstances(unitBoxGeo, whiteBasicMat, neonItems);
    this.addChunkedInstances(unitBoxGeo, ledgeMat, ledgeItems);
    this.addChunkedInstances(cornerCylGeo, ledgeMat, cornerItems);
    this.addChunkedInstances(umbrellaPoleGeo, poleMat, umbPoleItems);
    this.addChunkedInstances(umbrellaTopGeo, umbrellaTopMat, umbTopItems);
    this.addChunkedInstances(towerBaseGeo, stuccoWhiteMat, towerBaseItems);
    this.addChunkedInstances(towerRoofGeo, towerRoofMat, towerRoofItems);
    this.addChunkedInstances(unitBoxGeo, woodDeckMat, woodBoxItems);
    this.addChunkedInstances(roadPoolGeo, roadPoolMat, roadPoolItems);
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

  private normalizeCarModel(
    raw: THREE.Object3D,
    targetLen = 4.55,
    flip180 = false,
    simplify = false
  ): THREE.Group {
    const wrapper = new THREE.Group();
    const model = raw.clone(true);

    const box0 = new THREE.Box3().setFromObject(model);
    const size0 = new THREE.Vector3();
    box0.getSize(size0);

    // If model's length is along X instead of Z, rotate 90 deg so length aligns with Z
    if (size0.x > size0.z * 1.15) {
      model.rotation.y = Math.PI / 2;
    }
    if (flip180) {
      model.rotation.y += Math.PI;
    }

    const box1 = new THREE.Box3().setFromObject(model);
    const size1 = new THREE.Vector3();
    box1.getSize(size1);
    const scale = targetLen / Math.max(0.01, size1.z);
    model.scale.setScalar(scale);

    // NPC & show cars keep every part; only skip their shadow casting
    if (simplify) {
      model.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) child.castShadow = false;
      });
    }

    const box2 = new THREE.Box3().setFromObject(model);
    const center2 = new THREE.Vector3();
    box2.getCenter(center2);
    // Seat tires directly on the road surface (zero extra lift)
    model.position.set(-center2.x, -box2.min.y, -center2.z);

    if (!this.contactShadowGeo) {
      this.contactShadowGeo = new THREE.PlaneGeometry(2.65, 4.95);
    }
    if (!this.contactShadowMat) {
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        map: this.createContactShadowTexture(),
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
    }
    const shadow = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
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

    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);

    // 1. Load Ferrari FIRST with full bandwidth, then stagger secondary GLBs with brief yields
    const loadSecondaryCars = () => {
      setTimeout(() => {
        loader.load('/models/2010_lamborghini_reventon_roadster.glb', (gltf) => {
          lamboScene = gltf.scene;
          applyNpcAndShowCars();
          setTimeout(() => {
            loader.load('/models/2023_de_tomaso_p900.glb', (gltf2) => {
              p900Scene = gltf2.scene;
              applyNpcAndShowCars();
              setTimeout(() => {
                this.loadLuciaFn?.();
                loader.load('/models/free_1975_porsche_911_930_turbo.glb', (gltf3) => {
                  porscheScene = gltf3.scene;
                  applyNpcAndShowCars();
                  setTimeout(() => this.loadPedestrianGlbsFn?.(), 400);
                }, undefined, () => setTimeout(() => this.loadPedestrianGlbsFn?.(), 400));
              }, 350);
            }, undefined, () => {
              this.loadLuciaFn?.();
              setTimeout(() => this.loadPedestrianGlbsFn?.(), 400);
            });
          }, 350);
        }, undefined, () => {
          this.loadLuciaFn?.();
          setTimeout(() => this.loadPedestrianGlbsFn?.(), 400);
        });
      }, 600);
    };

    const loadPlayerFerrari = (retriesLeft: number) => {
      loader.load(
        '/models/ferrari.glb',
        (gltf) => {
          const model = gltf.scene;
          model.scale.setScalar(0.95);

          const playerPaint = new THREE.MeshStandardMaterial({
            color: 0x162d59,
            metalness: 0.9,
            roughness: 0.14,
          });
          this.ferrariTaillightMat = new THREE.MeshStandardMaterial({
            color: 0x6b0014,
            emissive: 0xff1e3c,
            emissiveIntensity: 0.85,
            roughness: 0.2,
            metalness: 0.1,
          });
          const ferrariHeadlightMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xfff2d2,
            emissiveIntensity: 2.2,
            roughness: 0.12,
            metalness: 0.1,
          });

          const spinWheels: THREE.Object3D[] = [];
          const steerPivots: THREE.Group[] = [];
          const ferrariTailMeshes: THREE.Mesh[] = [];

          const wheelGroups: THREE.Object3D[] = [];
          model.traverse((child) => {
            if (
              child.name === 'wheel_fl' ||
              child.name === 'wheel_fr' ||
              child.name === 'wheel_rl' ||
              child.name === 'wheel_rr'
            ) {
              wheelGroups.push(child);
            }
            if ((child as THREE.Mesh).isMesh) {
              const m = child as THREE.Mesh;
              m.castShadow = true;
              const matName = (m.material as THREE.MeshStandardMaterial)?.name;
              if (m.name === 'body' || matName === 'body' || matName === 'Body_Color') {
                m.material = playerPaint;
              }
              if (m.name === 'lights_red' || matName === 'Taillight_Glass') {
                m.material = this.ferrariTaillightMat!;
                ferrariTailMeshes.push(m);
              }
              if (m.name === 'lights' || m.name === 'leds' || matName === 'Projector_Glass') {
                m.material = ferrariHeadlightMat;
              }
            }
          });

          // At most 2 real SpotLights for the player's headlights + additive road light pools
          const hlLeft = new THREE.SpotLight(0xfff2d6, 26, 36, 0.44, 0.65, 1.6);
          hlLeft.position.set(-0.68, 0.72, 1.9);
          hlLeft.target.position.set(-0.9, 0.05, 16);
          const hlRight = new THREE.SpotLight(0xfff2d6, 26, 36, 0.44, 0.65, 1.6);
          hlRight.position.set(0.68, 0.72, 1.9);
          hlRight.target.position.set(0.9, 0.05, 16);

          const beamCanvas = document.createElement('canvas');
          beamCanvas.width = 128;
          beamCanvas.height = 256;
          const bctx = beamCanvas.getContext('2d')!;
          const bGrad = bctx.createRadialGradient(64, 240, 6, 64, 140, 130);
          bGrad.addColorStop(0, 'rgba(255, 242, 210, 0.55)');
          bGrad.addColorStop(0.55, 'rgba(255, 232, 185, 0.16)');
          bGrad.addColorStop(1, 'rgba(255, 220, 160, 0)');
          bctx.fillStyle = bGrad;
          bctx.fillRect(0, 0, 128, 256);
          const beamTex = new THREE.CanvasTexture(beamCanvas);
          beamTex.colorSpace = THREE.SRGBColorSpace;
          const headlightPool = new THREE.Mesh(
            new THREE.PlaneGeometry(5.6, 13.5),
            new THREE.MeshBasicMaterial({
              map: beamTex,
              transparent: true,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          );
          headlightPool.rotation.x = -Math.PI / 2;
          headlightPool.position.set(0, 0.035, 8.8);

          this.taillightPoolMat = new THREE.MeshBasicMaterial({
            map: beamTex,
            color: 0xff1e3c,
            transparent: true,
            opacity: 0.35,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const taillightPool = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 4.2), this.taillightPoolMat);
          taillightPool.rotation.x = -Math.PI / 2;
          taillightPool.rotation.z = Math.PI;
          taillightPool.position.set(0, 0.035, -3.9);

          model.add(hlLeft, hlLeft.target, hlRight, hlRight.target, headlightPool, taillightPool);

          for (const wg of wheelGroups) {
            spinWheels.push(wg);
            if ((wg.name === 'wheel_fl' || wg.name === 'wheel_fr') && wg.parent) {
              const pivot = new THREE.Group();
              pivot.position.copy(wg.position);
              wg.parent.add(pivot);
              wg.position.set(0, 0, 0);
              pivot.add(wg);
              steerPivots.push(pivot);
            }
          }

          if (!this.contactShadowGeo) {
            this.contactShadowGeo = new THREE.PlaneGeometry(2.6, 4.8);
          }
          if (!this.contactShadowMat) {
            this.contactShadowMat = new THREE.MeshBasicMaterial({
              map: this.createContactShadowTexture(),
              transparent: true,
              opacity: 0.9,
              depthWrite: false,
            });
          }
          const shadow = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
          shadow.rotation.x = -Math.PI / 2;
          shadow.position.y = 0.022;

          this.carBody.clear();
          this.carBody.add(shadow, model);
          this.allWheels = spinWheels;
          this.frontWheels = steerPivots;
          this.taillights = ferrariTailMeshes;

          this.renderer.compile(this.scene, this.camera);
          this.callbacks.onCarReady?.();

          ferrariScene = gltf.scene;
          applyNpcAndShowCars();
          loadSecondaryCars();
        },
        undefined,
        () => {
          if (retriesLeft > 0) {
            setTimeout(() => loadPlayerFerrari(retriesLeft - 1), 800);
          } else {
            this.callbacks.onCarReady?.();
            loadSecondaryCars();
          }
        }
      );
    };

    loadPlayerFerrari(2);

    // 2. Load Lamborghini Reventon, De Tomaso P900 & 1975 Porsche 911 Turbo for NPCs + Plaza Show Cars
    let lamboScene: THREE.Group | null = null;
    let p900Scene: THREE.Group | null = null;
    let porscheScene: THREE.Group | null = null;
    let ferrariScene: THREE.Group | null = null;

    const npcColors = [0xdc2626, 0x1d4ed8, 0xfacc15, 0xe2e8f0, 0x111827, 0x10b981, 0xb91c1c, 0xf97316, 0x64748b, 0x7c3aed, 0xff2e93, 0x00f0ff, 0xf59e0b, 0x3b82f6, 0xec4899, 0x22c55e];
    const npcPaintPalette = npcColors.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.88, roughness: 0.16 })
    );

    const applyNpcAndShowCars = () => {
      this.npcCars.forEach((npc, idx) => {
        const mod = idx % 3;
        const isLambo = mod === 0 && lamboScene;
        const isP900 = mod === 1 && p900Scene;
        const src = isLambo ? lamboScene : isP900 ? p900Scene : ferrariScene;
        if (!src) return;

        const norm = this.normalizeCarModel(src, 4.45, Boolean(isLambo || isP900), true);
        if (!isLambo && !isP900) {
          const npcPaint = npcPaintPalette[idx % npcPaintPalette.length];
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
        const norm = this.normalizeCarModel(src, 4.5, Boolean(isPorsche || isLambo || isP900), true);
        slot.clear();
        slot.add(norm);
      });
      this.scheduleWarmUp();
    };

    // Secondary car GLBs are staggered inside loadSecondaryCars() after Ferrari loads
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

    for (let i = 0; i < npcFleet.length; i++) {
      const spec = npcFleet[i];
      const built = this.createCarMesh(spec.color, spec.variant);
      const isOncoming = i % 2 === 0;
      const laneOffset = isOncoming ? -2.7 : 2.7;
      const speed = isOncoming ? -(0.008 + Math.random() * 0.005) : 0.006 + Math.random() * 0.004;
      const t = 0.08 + (i / npcFleet.length) * 0.88;

      this.scene.add(built.root);
      this.npcCars.push({
        group: built.root,
        t,
        prevT: t,
        speed,
        baseLane: laneOffset,
        laneOffset,
        prevLaneOffset: laneOffset,
        laneVel: 0,
        yieldFactor: 1,
        avoidLane: null,
      });
    }
  }

  private spawnNpcPedestrians() {
    const count = 14;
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

      // Pre-create one shared material variant per outfit tint instead of cloning per pedestrian mesh
      const tintedMatsByTint = new Map<number, Map<THREE.Material, THREE.Material>>();
      outfitTints.forEach((tint) => {
        const map = new Map<THREE.Material, THREE.Material>();
        const tintCol = new THREE.Color(tint);
        gltf.scene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const origMat = (child as THREE.Mesh).material;
            if (origMat && !Array.isArray(origMat) && !map.has(origMat)) {
              const matClone = origMat.clone() as THREE.MeshStandardMaterial;
              if (matClone.color) matClone.color.multiply(tintCol);
              map.set(origMat, matClone);
            }
          }
        });
        tintedMatsByTint.set(tint, map);
      });

      indices.forEach((pedIdx, k) => {
        const ped = this.pedestrians[pedIdx];
        const clone = SkeletonUtils.clone(gltf.scene);
        const heightVar = 0.94 + (pedIdx % 4) * 0.05;
        clone.scale.setScalar(baseScale * heightVar);
        clone.rotation.y = extraRotY;

        const tint = outfitTints[(pedIdx + k) % outfitTints.length];
        const matMap = tintedMatsByTint.get(tint)!;
        clone.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = false;
            if (m.material && !Array.isArray(m.material)) {
              const shared = matMap.get(m.material);
              if (shared) m.material = shared;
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

    // Defer Mixamo human models (5.2 MB) until Ferrari & song have loaded
    this.loadPedestrianGlbsFn = () => {
      loader.load('/models/human.glb', (gltf) => {
        attachPedestrianModel(gltf, [0, 2, 4, 6, 8, 10, 12], Math.PI);
        loader.load('/models/michelle.glb', (gltf2) => {
          attachPedestrianModel(gltf2, [1, 3, 5, 7, 9, 11, 13], 0);
          this.scheduleWarmUp();
        });
      });
    };
  }

  private createSignTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 384;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0d071b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    ctx.fillStyle = accent;
    ctx.font = 'bold 26px monospace';
    ctx.fillText('LEONIDA MISSION ZONE', 44, 70);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 60px sans-serif';
    ctx.fillText(title.slice(0, 22), 44, 160);

    ctx.fillStyle = '#d4cbe8';
    ctx.font = '28px sans-serif';
    ctx.fillText(subtitle.slice(0, 44), 44, 220);

    ctx.fillStyle = accent;
    ctx.fillRect(44, 276, 360, 60);
    ctx.fillStyle = '#080312';
    ctx.font = 'bold 26px monospace';
    ctx.fillText('TAP TO VIEW / REGISTER', 60, 315);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  private buildLandmarks() {
    ROAD_STOPS.forEach((stop) => {
      if (stop.id === 'hero') return;

      const stopRoadT = this.toRoadT(stop.t);
      const p = this.roadCurve.getPointAt(stopRoadT);
      const tan = this.roadCurve.getTangentAt(stopRoadT).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();

      const sideMult = stop.side === 'left' ? -1 : stop.side === 'right' ? 1 : 0;
      const offsetDist = sideMult === 0 ? 0 : 11.2;
      const pos = p.clone().addScaledVector(right, sideMult * offsetDist);

      const ev = EVENTS.find((e) => e.id === stop.id);
      const accentStr = ev ? ev.accentColor : stop.side === 'left' ? '#00f0ff' : '#ff2e93';
      const accentHex = ev ? ev.accentHex : stop.side === 'left' ? 0x00f0ff : 0xff2e93;
      const subtitle = ev ? ev.tagline : 'Techfiesta 26-27 • Shree Devi College';

      const group = new THREE.Group();
      group.position.copy(pos);
      group.lookAt(p.clone().addScaledVector(tan, -6));

      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(7.8, 0.1, 9.0),
        new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.25 })
      );
      pad.position.y = 0.06;
      group.add(pad);

      const pillarGeo = new THREE.BoxGeometry(0.42, 7.2, 0.42);
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e1433, metalness: 0.7 });
      const pL = new THREE.Mesh(pillarGeo, pillarMat);
      pL.position.set(-3.4, 3.6, 0);
      const pR = pL.clone();
      pR.position.x = 3.4;
      group.add(pL, pR);

      const tex = this.createSignTexture(stop.label, subtitle, accentStr);
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(7.4, 3.7),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
      );
      board.position.set(0, 5.2, 0);
      board.userData = { stopId: stop.id };
      group.add(board);

      this.scene.add(group);
      this.landmarks.push({ stop, mesh: group, hitMesh: board });
    });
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

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused) {
      this.timer.update();
      if (!this.rafId) {
        this.animate();
      }
    }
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

  private applyPhoneCameraOffset() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w <= 768) {
      // Shift frustum window down so the whole car sits cleanly above the bottom card
      this.camera.setViewOffset(w, h, 0, Math.round(h * 0.16), w, h);
    } else {
      this.camera.clearViewOffset();
    }
  }

  // Sharpest allowed ratio: native up to 2x, capped at about 4 million pixels
  private maxPixelRatio(): number {
    const area = Math.max(1, window.innerWidth * window.innerHeight);
    return Math.min(window.devicePixelRatio, 2, Math.max(1, Math.sqrt(4_000_000 / area)));
  }

  private warmTimer = 0;

  private scheduleWarmUp() {
    window.clearTimeout(this.warmTimer);
    this.warmTimer = window.setTimeout(() => this.warmUp(), 120);
  }

  // Draw everything once off screen, hidden areas included, so shaders, textures and
  // geometry are already on the GPU before the player first reaches them
  private warmUp() {
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
    });
    const prevBlur = this.motionBlurPass.uniforms.uBlur.value;
    this.motionBlurPass.uniforms.uBlur.value = 0.04;
    if (this.gtaoPass) {
      this.gtaoPass.tDepth = this.composer.readBuffer.depthTexture;
      this.gtaoPass.syncCamera(this.camera);
    }
    this.composer.render();
    this.motionBlurPass.uniforms.uBlur.value = prevBlur;
    hidden.forEach((o) => (o.visible = false));
    culled.forEach((o) => (o.frustumCulled = true));
  }

  private applyRendererSize(pr: number) {
    this.currentPr = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    if (this.bloomPass) {
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(window.innerWidth * 0.5)),
        Math.max(1, Math.floor(window.innerHeight * 0.5))
      );
    }
  }

  private onResize = () => {
    const pr = this.maxPixelRatio();

    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.applyPhoneCameraOffset();
    this.camera.updateProjectionMatrix();
    this.gtaoPass?.syncCamera(this.camera);
    this.applyRendererSize(pr);
  };

  private stepSimulation(fixedDt: number) {
    this.prevSimT = this.simT;
    this.prevSimLaneOffset = this.simLaneOffset;

    this.simT = THREE.MathUtils.damp(this.simT, this.targetT, 9.0, fixedDt);
    const deltaT = this.simT - this.prevSimT;
    const instVel = deltaT / fixedDt;
    const velLambda = Math.abs(instVel) < Math.abs(this.velocity) ? 28.7 : 16.5;
    this.velocity = THREE.MathUtils.damp(this.velocity, instVel, velLambda, fixedDt);

    if (this.steerInput !== 0) {
      this.baseLaneOffset = THREE.MathUtils.clamp(
        this.baseLaneOffset + this.steerInput * fixedDt * 6.8,
        -4.3,
        4.3
      );
    }

    const normProgress = this.toNormProgress(this.simT);
    const desiredPlayerLane = normProgress >= 0.91 ? 0.0 : this.baseLaneOffset;
    this.simLaneOffset = THREE.MathUtils.damp(this.simLaneOffset, desiredPlayerLane, 5.5, fixedDt);

    // Unified distance-in-metres NPC avoidance with start/release hysteresis,
    // critically damped lateral smoothing, and yield/slowdown on overlap (no teleporting)
    const AVOID_START_ALONG_M = 15.0;
    const AVOID_START_ACROSS_M = 2.6;
    const AVOID_RELEASE_ALONG_M = 22.0;
    const AVOID_RELEASE_ACROSS_M = 3.4;
    const YIELD_ALONG_M = 6.5;
    const YIELD_ACROSS_M = 2.2;
    const OMEGA = 5.5;

    for (const npc of this.npcCars) {
      npc.prevT = npc.t;
      npc.prevLaneOffset = npc.laneOffset;

      const alongM = Math.abs(npc.t - this.simT) * this.roadLength;
      const acrossM = Math.abs(npc.laneOffset - this.simLaneOffset);

      if (npc.avoidLane === null) {
        if (alongM < AVOID_START_ALONG_M && acrossM < AVOID_START_ACROSS_M) {
          npc.avoidLane = this.simLaneOffset >= 0 ? -3.35 : 3.35;
        }
      } else if (alongM > AVOID_RELEASE_ALONG_M || Math.abs(npc.baseLane - this.simLaneOffset) > AVOID_RELEASE_ACROSS_M) {
        npc.avoidLane = null;
      }

      const targetNpcLane = npc.avoidLane !== null ? npc.avoidLane : npc.baseLane;
      const x = npc.laneOffset - targetNpcLane;
      const exp = Math.exp(-OMEGA * fixedDt);
      const nextX = (x + (npc.laneVel + OMEGA * x) * fixedDt) * exp;
      npc.laneVel = (npc.laneVel - OMEGA * (npc.laneVel + OMEGA * x) * fixedDt) * exp;
      npc.laneOffset = targetNpcLane + nextX;

      // Slow / yield smoothly if cars would still overlap
      const wouldOverlap = alongM < YIELD_ALONG_M && Math.abs(npc.laneOffset - this.simLaneOffset) < YIELD_ACROSS_M;
      npc.yieldFactor = THREE.MathUtils.damp(npc.yieldFactor, wouldOverlap ? 0.08 : 1.0, 10.0, fixedDt);

      npc.t += npc.speed * npc.yieldFactor * fixedDt;
      if (npc.t > 0.98) {
        npc.t -= 0.96;
        npc.prevT = npc.t;
      } else if (npc.t < 0.02) {
        npc.t += 0.96;
        npc.prevT = npc.t;
      }
    }
  }

  private animate = () => {
    if (this.paused) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const elapsed = this.timer.getElapsed();

    // Animate ocean wave shimmer
    this.oceanMap.offset.y -= dt * 0.09;
    this.oceanBump.offset.y -= dt * 0.14;

    // Fixed 60Hz simulation step with render interpolation
    this.simAccumulator = Math.min(this.simAccumulator + dt, this.FIXED_DT * 4);
    while (this.simAccumulator >= this.FIXED_DT) {
      this.stepSimulation(this.FIXED_DT);
      this.simAccumulator -= this.FIXED_DT;
    }
    const alpha = this.simAccumulator / this.FIXED_DT;

    const prevRenderT = this.currentT;
    this.currentT = THREE.MathUtils.lerp(this.prevSimT, this.simT, alpha);
    const deltaT = this.currentT - prevRenderT;

    const prevLane = this.laneOffset;
    this.laneOffset = THREE.MathUtils.lerp(this.prevSimLaneOffset, this.simLaneOffset, alpha);
    const lateralSpeed = (this.laneOffset - prevLane) / Math.max(dt, 0.008);

    // Position interpolated NPC Traffic Cars (hide far-away cars)
    for (const npc of this.npcCars) {
      const renderNpcT = THREE.MathUtils.lerp(npc.prevT, npc.t, alpha);
      const tDist = Math.abs(renderNpcT - this.currentT);
      if (tDist > 0.18) {
        npc.group.visible = false;
        continue;
      }
      npc.group.visible = true;

      const renderNpcLane = THREE.MathUtils.lerp(npc.prevLaneOffset, npc.laneOffset, alpha);
      this.roadCurve.getPointAt(renderNpcT, this._tmpP);
      this.roadCurve.getTangentAt(renderNpcT, this._tmpTan).normalize();
      this._tmpRight.crossVectors(this._tmpTan, this._up).normalize();
      this._tmpPos.copy(this._tmpP).addScaledVector(this._tmpRight, renderNpcLane);
      npc.group.position.copy(this._tmpPos);

      const lookDir = npc.speed > 0 ? -1 : 1;
      this._tmpLook.copy(this._tmpPos).addScaledVector(this._tmpTan, lookDir * 5);
      npc.group.lookAt(this._tmpLook);
    }

    // Update Realistic Animated Human Pedestrians (hide & pause far-away ones)
    for (const ped of this.pedestrians) {
      ped.baseT += ped.walkSpeed * dt;
      if (ped.baseT > 0.97) ped.baseT = 0.03;
      if (ped.baseT < 0.03) ped.baseT = 0.97;

      if (Math.abs(ped.baseT - this.currentT) > 0.16) {
        ped.group.visible = false;
        continue;
      }
      ped.group.visible = true;

      this.roadCurve.getPointAt(ped.baseT, this._tmpP);
      this.roadCurve.getTangentAt(ped.baseT, this._tmpTan).normalize();
      this._tmpRight.crossVectors(this._tmpTan, this._up).normalize();
      this._tmpPos.copy(this._tmpP).addScaledVector(this._tmpRight, ped.sideOffset);
      this._tmpPos.y = 0.16;
      ped.group.position.copy(this._tmpPos);

      const walkDir = ped.walkSpeed >= 0 ? 1 : -1;
      this._tmpLook.copy(this._tmpPos).addScaledVector(this._tmpTan, walkDir * 3);
      ped.group.lookAt(this._tmpLook);
      ped.mixer?.update(dt);
    }

    const normProgress = this.toNormProgress(this.currentT);
    const isParkedAtEnd = normProgress >= 0.975;

    // Hide distant finale plaza & Lucia when driving early road
    if (this.plazaGroup) {
      this.plazaGroup.visible = normProgress >= 0.72;
    }
    if (this.luciaSpot) {
      const nearLucia = normProgress >= 0.75;
      this.luciaSpot.visible = nearLucia;
      if (nearLucia) {
        this.luciaMixer?.update(dt);
        this.luciaSpot.position.x = this.luciaBasePos.x + Math.sin(elapsed * 0.9) * 0.5;
        this.luciaSpot.position.z = this.luciaBasePos.z + Math.cos(elapsed * 0.9) * 0.35;
        this.luciaSpot.rotation.y = Math.sin(elapsed * 0.9) * 0.38 - 0.35;
        if (this.luciaModel) {
          this.luciaModel.position.y = Math.abs(Math.sin(elapsed * 3.2)) * 0.035;
        }
      }
    }

    const overtakeRoll = THREE.MathUtils.clamp(-lateralSpeed * 0.008, -0.035, 0.035);

    this.roadCurve.getPointAt(this.currentT, this._tmpP);
    const lookT = Math.min(0.999, this.currentT + 0.014);
    this.roadCurve.getPointAt(lookT, this._tmpLook);
    this.roadCurve.getTangentAt(this.currentT, this._tmpTan).normalize();
    this._tmpRight.crossVectors(this._tmpTan, this._up).normalize();

    this._tmpPos.copy(this._tmpP).addScaledVector(this._tmpRight, this.laneOffset);
    this._tmpNext.copy(this._tmpLook).addScaledVector(this._tmpRight, this.laneOffset);

    const mph = isParkedAtEnd ? 0 : Math.min(165, Math.round(Math.abs(this.velocity) * 2400));
    const dir: 'DRIVE' | 'REVERSE' | 'PARK' =
      isParkedAtEnd || mph < 2 ? 'PARK' : this.velocity >= 0 ? 'DRIVE' : 'REVERSE';
    this.callbacks.onSpeedChange(mph, dir);

    this.carGroup.position.copy(this._tmpPos);
    this.carGroup.lookAt(this._tmpNext);
    this.carBody.position.y = mph > 2 ? Math.sin(this.currentT * 900) * 0.014 : 0;
    this.carBody.rotation.y = THREE.MathUtils.damp(this.carBody.rotation.y, Math.PI, 5.0, dt);

    // Snap sun shadow camera to shadow-map texels to prevent edge shimmering while moving
    this._sunLightDir.copy(this.sunOffset).normalize();
    this._sunRight.crossVectors(this._up, this._sunLightDir).normalize();
    this._sunUp.crossVectors(this._sunLightDir, this._sunRight).normalize();
    const texelSize = (18 * 2) / 2048;
    const rightDot = Math.round(this._tmpPos.dot(this._sunRight) / texelSize) * texelSize;
    const upDot = Math.round(this._tmpPos.dot(this._sunUp) / texelSize) * texelSize;
    const fwdDot = this._tmpPos.dot(this._sunLightDir);
    this._snappedTarget
      .copy(this._sunRight)
      .multiplyScalar(rightDot)
      .addScaledVector(this._sunUp, upDot)
      .addScaledVector(this._sunLightDir, fwdDot);
    this.sunTarget.position.copy(this._snappedTarget);
    this.sunLight.position.copy(this._snappedTarget).add(this.sunOffset);
    this.carBody.rotation.z = THREE.MathUtils.damp(
      this.carBody.rotation.z,
      overtakeRoll - this.steerInput * 0.045,
      7.7,
      dt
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
    this.focusSideYaw = THREE.MathUtils.damp(this.focusSideYaw, desiredFocusYaw, 3.7, dt);

    const wheelSteer = THREE.MathUtils.clamp(-lateralSpeed * 0.05 - this.steerInput * 0.25, -0.35, 0.35);
    this.frontWheels.forEach((fw) => {
      fw.rotation.y = THREE.MathUtils.damp(fw.rotation.y, wheelSteer, 9.8, dt);
    });

    // Brighten brake lights when braking, reversing, or stopped!
    const isBraking = mph < this.prevMph - 1 || this.velocity < -0.0005 || mph < 2;
    this.prevMph = mph;
    if (this.ferrariTaillightMat) {
      this.ferrariTaillightMat.color.setHex(isBraking ? 0xff1e3c : 0x5c0010);
      this.ferrariTaillightMat.emissiveIntensity = isBraking ? 3.2 : 0.75;
    }
    if (this.taillightPoolMat) {
      this.taillightPoolMat.opacity = isBraking ? 0.45 : 0.18;
    } else {
      const tailColor = isBraking ? 0xff1e3c : 0x6b0014;
      this.taillights.forEach((t) => {
        (t.material as THREE.MeshBasicMaterial).color.setHex(tailColor);
      });
    }

    // Smoothly swing camera to show the FRONT of the vehicle when scrolling in reverse
    const targetRev = !isParkedAtEnd && this.velocity < -0.002 ? 1 : 0;
    this.reverseCamBlend = THREE.MathUtils.damp(this.reverseCamBlend, targetRev, 5.0, dt);
    const dirSign = 1 - 2 * this.reverseCamBlend;

    const isMobile = window.innerWidth < 768;
    const isPortrait = window.innerHeight > window.innerWidth;

    if (isParkedAtEnd) {
      this.finaleOrbitAngle += dt * 0.35;
      const orbitRadius = isPortrait ? 10.5 : isMobile ? 8.6 : 7.6;
      this._tmpCamPos.set(
        this._tmpPos.x + Math.sin(this.finaleOrbitAngle) * orbitRadius,
        isPortrait ? 3.3 : isMobile ? 2.85 : 2.6,
        this._tmpPos.z + Math.cos(this.finaleOrbitAngle) * orbitRadius
      );
      this._tmpCamLook.set(this._tmpPos.x, 1.15, this._tmpPos.z);
    } else {
      this.finaleOrbitAngle = 0;
      const camBack = isPortrait ? 8.2 : isMobile ? 7.0 : 6.0;
      const camHeight = isPortrait ? 3.2 : isMobile ? 2.75 : 2.35;
      const lookAhead = isPortrait ? 13 : 10;
      this._tmpCamPos
        .copy(this._tmpPos)
        .addScaledVector(this._tmpTan, -camBack * dirSign)
        .addScaledVector(this._tmpRight, -this.focusSideYaw * (isMobile ? 3.2 : 5));
      this._tmpCamPos.y += camHeight;
      this._tmpCamLook
        .copy(this._tmpPos)
        .addScaledVector(this._tmpTan, lookAhead * dirSign)
        .addScaledVector(this._tmpRight, this.focusSideYaw * (isMobile ? 6 : 10));
      this._tmpCamLook.y += 1.25;
    }

    const targetFov = isPortrait ? 72 : 48;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6.3, dt);
      this.camera.updateProjectionMatrix();
    }

    const camLambda = isParkedAtEnd ? 7.7 : 32.7;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this._tmpCamPos.x, camLambda, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this._tmpCamPos.y, camLambda, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this._tmpCamPos.z, camLambda, dt);
    if (!this.camLookInit) {
      this._camLookCurr.copy(this._tmpCamLook);
      this.camLookInit = true;
    } else {
      this._camLookCurr.x = THREE.MathUtils.damp(this._camLookCurr.x, this._tmpCamLook.x, camLambda, dt);
      this._camLookCurr.y = THREE.MathUtils.damp(this._camLookCurr.y, this._tmpCamLook.y, camLambda, dt);
      this._camLookCurr.z = THREE.MathUtils.damp(this._camLookCurr.z, this._tmpCamLook.z, camLambda, dt);
    }
    this.camera.lookAt(this._camLookCurr);

    // Edge-only motion blur above 60 mph, fading smoothly in and out
    const targetBlur =
      !isParkedAtEnd && mph > 60 ? Math.min(1, (mph - 60) / 90) * 0.068 : 0;
    this.motionBlurAmount = THREE.MathUtils.damp(this.motionBlurAmount, targetBlur, 8.0, dt);
    this.motionBlurPass.uniforms.uBlur.value = this.motionBlurAmount;

    if (this.gtaoPass && this.gtaoPass.enabled) {
      this.gtaoPass.tDepth = this.composer.readBuffer.depthTexture;
      this.gtaoPass.syncCamera(this.camera);
    }

    this.renderer.info.reset();
    this.composer.render();

    // Adaptive pixel ratio + FPS < 45 effect downgrade ladder (AO -> Bloom -> Blur)
    const frameMs = dt * 1000;
    this.avgFrameMs = THREE.MathUtils.lerp(this.avgFrameMs, frameMs, 0.06);
    const nowPerf = performance.now();
    if (elapsed > 10 && nowPerf - this.lastQualityDropTime > 2000 && this.avgFrameMs > 22.2) {
      this.lastQualityDropTime = nowPerf;
      if (this.qualityTier === 0 && this.gtaoPass?.enabled) {
        this.gtaoPass.enabled = false;
        this.qualityTier = 1;
      } else if (this.qualityTier <= 1 && this.bloomPass?.enabled) {
        this.bloomPass.enabled = false;
        this.qualityTier = 2;
      } else if (this.qualityTier <= 2 && this.motionBlurPass.enabled) {
        this.motionBlurPass.enabled = false;
        this.qualityTier = 3;
      }
    }
    // Skip the loading period, then move resolution down or back up as speed allows
    if (elapsed > 10 && nowPerf - this.lastAdaptTime > 2000) {
      const maxPr = this.maxPixelRatio();
      const minPr = Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1.25 : 1);
      let next = this.currentPr;
      if (this.avgFrameMs > 28) next = Math.max(minPr, this.currentPr - 0.2);
      else if (this.avgFrameMs < 18) next = Math.min(maxPr, this.currentPr + 0.2);
      if (Math.abs(next - this.currentPr) > 0.01) {
        this.lastAdaptTime = nowPerf;
        this.applyRendererSize(next);
      }
    }

    if (this.debugEl) {
      this.debugFrames++;
      if (nowPerf - this.debugLastTime >= 250) {
        this.debugFps = Math.round((this.debugFrames * 1000) / (nowPerf - this.debugLastTime));
        this.debugFrames = 0;
        this.debugLastTime = nowPerf;
        this.debugEl.textContent = `FPS: ${this.debugFps}\nCalls: ${this.renderer.info.render.calls}\nTris: ${this.renderer.info.render.triangles.toLocaleString()}`;
      }
    }
  };

  public destroy() {
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.warmTimer);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('fullscreenchange', this.onResize);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.gtaoPass?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
