import * as THREE from 'three';
import { EVENTS, ROAD_STOPS, RoadStop } from '../data/festData';

export interface WorldCallbacks {
  onStopChange: (stop: RoadStop | null, progress: number) => void;
  onSpeedChange: (mph: number, direction: 'DRIVE' | 'REVERSE' | 'PARK') => void;
  onSelectStop: (stopId: string) => void;
  onCollision?: () => void;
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
  laneOffset: number;
}

interface NpcPedestrian {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  baseT: number;
  sideOffset: number;
  walkSpeed: number;
  phase: number;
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
  private landmarks: Landmark[] = [];
  private npcCars: NpcCar[] = [];
  private pedestrians: NpcPedestrian[] = [];
  private oceanMap!: THREE.CanvasTexture;
  private oceanBump!: THREE.CanvasTexture;
  private maxAniso = 1;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private targetT = 0.015;
  private currentT = 0.015;
  private velocity = 0;
  private baseLaneOffset = 2.45;
  private laneOffset = 2.45;
  private steerInput = 0;
  private activeStopId: string | null = 'hero';
  private focusSideYaw = 0;
  private callbacks: WorldCallbacks;
  private clock = new THREE.Clock();
  private rafId = 0;

  private downX = 0;
  private downY = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: WorldCallbacks) {
    this.callbacks = callbacks;

    const isLowEnd = window.innerWidth < 768;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isLowEnd,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = !isLowEnd;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x28103a, 0.0058);

    this.camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / window.innerHeight,
      0.1,
      540
    );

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
    this.spawnNpcPedestrians();

    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp);

    this.animate();
  }

  private createRoadCurve(): THREE.CatmullRomCurve3 {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(3, 0, -55),
      new THREE.Vector3(-11, 0, -115),
      new THREE.Vector3(12, 0, -175),
      new THREE.Vector3(-14, 0, -235),
      new THREE.Vector3(11, 0, -295),
      new THREE.Vector3(-7, 0, -355),
      new THREE.Vector3(0, 0, -420),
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
    envScene.add(envSky);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xffa680, 0x1c1033, 0.95);
    this.scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xff9a5c, 2.5);
    sunLight.position.set(40, 48, -320);
    sunLight.castShadow = window.innerWidth >= 768;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 480;
    const d = 125;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    this.scene.add(sunLight);

    const coolBounce = new THREE.DirectionalLight(0x38bdf8, 0.6);
    coolBounce.position.set(-35, 22, 50);
    this.scene.add(coolBounce);
  }

  private configureTex(tex: THREE.CanvasTexture, rx: number, ry: number): THREE.CanvasTexture {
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
    const skyGeo = new THREE.SphereGeometry(500, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x070312) },
        midColor: { value: new THREE.Color(0x3d1152) },
        horizonColor: { value: new THREE.Color(0xff6b57) },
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
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.22, max(h, 0.0)));
          col = mix(col, topColor, smoothstep(0.2, 0.72, max(h, 0.0)));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(48, 48),
      new THREE.MeshBasicMaterial({ color: 0xffb26b, fog: false })
    );
    sun.position.set(18, 34, -460);
    this.scene.add(sun);

    // Coastal turf terrain with PBR bump
    const turf = this.createTerrainPBR('#1b2620', '#2b3d2c', 45, 45);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(820, 820),
      new THREE.MeshStandardMaterial({
        map: turf.map,
        bumpMap: turf.bumpMap,
        bumpScale: 0.12,
        roughness: 0.92,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.1, -210);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Ocean with animated PBR wave bump
    const oceanPBR = this.createOceanPBR();
    this.oceanMap = oceanPBR.map;
    this.oceanBump = oceanPBR.bumpMap;
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(360, 640),
      new THREE.MeshStandardMaterial({
        map: this.oceanMap,
        bumpMap: this.oceanBump,
        bumpScale: 0.18,
        roughness: 0.12,
        metalness: 0.88,
      })
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(205, -0.04, -210);
    this.scene.add(ocean);

    // Beach sand with PBR ripple bump
    const sandPBR = this.createTerrainPBR('#735b4c', '#a88870', 6, 48);
    const sand = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 640),
      new THREE.MeshStandardMaterial({
        map: sandPBR.map,
        bumpMap: sandPBR.bumpMap,
        bumpScale: 0.14,
        roughness: 0.95,
      })
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(29, -0.06, -210);
    this.scene.add(sand);
  }

  private buildRoadAndSidewalks() {
    const segments = 260;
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

      const swLIn = p.clone().addScaledVector(right, -roadHalfWidth);
      const swLOut = p.clone().addScaledVector(right, -(roadHalfWidth + 3.2));
      const swRIn = p.clone().addScaledVector(right, roadHalfWidth);
      const swROut = p.clone().addScaledVector(right, roadHalfWidth + 3.2);

      swPositions.push(
        swLOut.x, 0.14, swLOut.z,
        swLIn.x, 0.14, swLIn.z,
        swRIn.x, 0.14, swRIn.z,
        swROut.x, 0.14, swROut.z
      );
      swUvs.push(0, t * 55, 1, t * 55, 0, t * 55, 1, t * 55);

      if (i < segments) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        indices.push(a, b, c, b, d, c);

        const s = i * 4;
        const ns = (i + 1) * 4;
        swIndices.push(s, s + 1, ns, s + 1, ns + 1, ns);
        swIndices.push(s + 2, s + 3, ns + 2, s + 3, ns + 3, ns + 2);
      }
    }

    const asphalt = this.createAsphaltPBR();
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const roadMesh = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({
        map: asphalt.map,
        bumpMap: asphalt.bumpMap,
        bumpScale: 0.06,
        roughnessMap: asphalt.roughnessMap,
        roughness: 0.45,
        metalness: 0.25,
      })
    );
    roadMesh.receiveShadow = true;
    this.scene.add(roadMesh);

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

  private buildPalmsAndCity() {
    const barkPBR = this.createTerrainPBR('#4c3429', '#2b1b14', 1, 10);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkPBR.map,
      bumpMap: barkPBR.bumpMap,
      bumpScale: 0.15,
      roughness: 0.92,
    });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1d4a32, roughness: 0.58 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x30303e, metalness: 0.85, roughness: 0.25 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe0b2 });

    const bldgCyan = this.createBuildingPBR('#00f0ff');
    const bldgPink = this.createBuildingPBR('#ff2e93');

    for (let i = 2; i < 54; i++) {
      const t = i / 56;
      const p = this.roadCurve.getPointAt(t);
      const tan = this.roadCurve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();

      [-1, 1].forEach((dir) => {
        const palm = new THREE.Group();
        palm.position.copy(p).addScaledVector(right, dir * (8.4 + Math.random() * 1.2));
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.23, 6.5, 8), trunkMat);
        trunk.position.y = 3.25;
        trunk.rotation.z = dir * -0.09;
        trunk.castShadow = true;
        palm.add(trunk);

        for (let f = 0; f < 6; f++) {
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3.1, 4), leafMat);
          frond.position.set(dir * 0.28, 6.3, 0);
          frond.rotation.z = Math.PI / 2.4;
          frond.rotation.y = (f / 6) * Math.PI * 2;
          palm.add(frond);
        }
        this.scene.add(palm);

        if (i % 4 === 0) {
          const lamp = new THREE.Group();
          lamp.position.copy(p).addScaledVector(right, dir * 6.3);
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 5.4, 6), poleMat);
          post.position.y = 2.7;
          const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.08), poleMat);
          arm.position.set(-dir * 0.65, 5.35, 0);
          const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.18), bulbMat);
          bulb.position.set(-dir * 1.2, 5.28, 0);
          lamp.add(post, arm, bulb);

          if (i % 8 === 0) {
            const ptLight = new THREE.PointLight(0xffb478, 5.5, 22, 1.8);
            ptLight.position.set(-dir * 1.2, 4.9, 0);
            lamp.add(ptLight);
          }
          this.scene.add(lamp);
        }

        if (i % 2 === 0 && dir === -1) {
          const h = 20 + Math.random() * 40;
          const w = 7.5 + Math.random() * 8;
          const bTex = Math.random() > 0.5 ? bldgCyan : bldgPink;
          const bldg = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, w),
            new THREE.MeshStandardMaterial({
              map: bTex.map,
              roughnessMap: bTex.roughnessMap,
              metalness: 0.5,
            })
          );
          bldg.position.copy(p).addScaledVector(right, -(24 + Math.random() * 24));
          bldg.position.y = h / 2 - 0.1;
          this.scene.add(bldg);
        }
      });
    }
  }

  private createCarMesh(paintHex: number, isPlayer: boolean): {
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

    const shape = new THREE.Shape();
    shape.moveTo(-2.26, 0.22);
    shape.lineTo(-2.16, 0.53);
    shape.lineTo(-1.12, 0.74);
    shape.lineTo(-0.34, 1.11);
    shape.lineTo(0.76, 1.11);
    shape.lineTo(1.76, 0.83);
    shape.lineTo(2.22, 0.78);
    shape.lineTo(2.26, 0.24);
    shape.lineTo(-2.26, 0.22);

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

    const paintMat = new THREE.MeshPhysicalMaterial({
      color: paintHex,
      metalness: 0.88,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const chassis = new THREE.Mesh(bodyGeo, paintMat);
    chassis.castShadow = true;
    root.add(chassis);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x050814,
      metalness: 0.92,
      roughness: 0.04,
      clearcoat: 1.0,
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.33, 1.66), glassMat);
    canopy.position.set(0, 0.96, 0.16);
    root.add(canopy);

    const darkTrim = new THREE.MeshStandardMaterial({ color: 0x0b0b10, metalness: 0.6, roughness: 0.4 });
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.08), darkTrim);
    grille.position.set(0, 0.34, -2.26);
    root.add(grille);

    const pipeGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.14, 10);
    pipeGeo.rotateX(Math.PI / 2);
    const pL = new THREE.Mesh(pipeGeo, darkTrim);
    pL.position.set(-0.55, 0.3, 2.26);
    const pR = pL.clone();
    pR.position.x = 0.55;
    root.add(pL, pR);

    if (isPlayer) {
      const mirrorGeo = new THREE.BoxGeometry(0.24, 0.1, 0.14);
      const mL = new THREE.Mesh(mirrorGeo, paintMat);
      mL.position.set(-1.08, 0.82, -0.45);
      const mR = mL.clone();
      mR.position.x = 1.08;
      root.add(mL, mR);

      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.06, 0.34), darkTrim);
      wing.position.set(0, 1.05, 2.02);
      const sL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.18), darkTrim);
      sL.position.set(-0.62, 0.9, 2.0);
      const sR = sL.clone();
      sR.position.x = 0.62;
      root.add(wing, sL, sR);

      const headlight = new THREE.SpotLight(0xe0fbff, 6.0, 48, Math.PI / 4.8, 0.55, 1.2);
      headlight.position.set(0, 0.62, -2.15);
      const headTarget = new THREE.Object3D();
      headTarget.position.set(0, 0, -20);
      root.add(headlight, headTarget);
      headlight.target = headTarget;
    }

    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff1e4d });
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.09, 0.06), tailMat);
    tailBar.position.set(0, 0.66, 2.24);
    taillights.push(tailBar);
    root.add(tailBar);

    const headMat = new THREE.MeshBasicMaterial({ color: 0xe6fcff });
    const hL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.08), headMat);
    hL.position.set(-0.68, 0.48, -2.23);
    const hR = hL.clone();
    hR.position.x = 0.68;
    root.add(hL, hR);

    const tireGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.28, 22);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x101015, roughness: 0.78 });
    const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.29, 14);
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

  private buildRealisticCar() {
    const built = this.createCarMesh(0x230c3d, true);
    this.carBody.add(built.root);
    this.allWheels = built.wheels;
    this.frontWheels = built.frontPivots;
    this.taillights = built.taillights;
    this.carGroup.add(this.carBody);
  }

  private spawnNpcTraffic() {
    const npcColors = [0xd92659, 0x1d4ed8, 0xeab308, 0xe2e8f0, 0x10b981, 0x7c3aed];
    for (let i = 0; i < 10; i++) {
      const color = npcColors[i % npcColors.length];
      const built = this.createCarMesh(color, false);
      const isOncoming = i % 2 === 0;
      const laneOffset = isOncoming ? -2.7 : 2.7;
      const speed = isOncoming ? -(0.008 + Math.random() * 0.005) : 0.006 + Math.random() * 0.004;
      const t = 0.08 + (i / 10) * 0.88;

      this.scene.add(built.root);
      this.npcCars.push({ group: built.root, t, speed, laneOffset });
    }
  }

  private spawnNpcPedestrians() {
    const shirtColors = [0xff2e93, 0x00f0ff, 0xfbbf24, 0xffffff, 0xa855f7, 0xf97316];
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd99b78, roughness: 0.7 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

    for (let i = 0; i < 24; i++) {
      const group = new THREE.Group();
      const shirtMat = new THREE.MeshStandardMaterial({
        color: shirtColors[i % shirtColors.length],
        roughness: 0.65,
      });

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), shirtMat);
      torso.position.y = 1.08;
      torso.castShadow = true;

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), skinMat);
      head.position.y = 1.52;

      const legGeo = new THREE.BoxGeometry(0.15, 0.58, 0.16);
      const leftLeg = new THREE.Mesh(legGeo, pantsMat);
      leftLeg.position.set(-0.11, 0.45, 0);
      const rightLeg = new THREE.Mesh(legGeo, pantsMat);
      rightLeg.position.set(0.11, 0.45, 0);

      const armGeo = new THREE.BoxGeometry(0.12, 0.48, 0.12);
      const leftArm = new THREE.Mesh(armGeo, skinMat);
      leftArm.position.set(-0.29, 1.05, 0);
      const rightArm = new THREE.Mesh(armGeo, skinMat);
      rightArm.position.set(0.29, 1.05, 0);

      group.add(torso, head, leftLeg, rightLeg, leftArm, rightArm);
      this.scene.add(group);

      const sideSign = i % 2 === 0 ? -1 : 1;
      this.pedestrians.push({
        group,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        baseT: 0.05 + (i / 24) * 0.9,
        sideOffset: sideSign * (7.1 + (i % 3) * 0.55),
        walkSpeed: (i % 2 === 0 ? 1 : -1) * (0.002 + Math.random() * 0.0015),
        phase: Math.random() * Math.PI * 2,
      });
    }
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

      const p = this.roadCurve.getPointAt(stop.t);
      const tan = this.roadCurve.getTangentAt(stop.t).normalize();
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

      const bayLight = new THREE.PointLight(accentHex, 7.5, 22, 1.5);
      bayLight.position.set(0, 5.0, 0);
      group.add(bayLight);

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
    this.targetT = THREE.MathUtils.clamp(progress, 0.01, 0.985);
  }

  public setSteerInput(dir: number) {
    this.steerInput = THREE.MathUtils.clamp(dir, -1, 1);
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
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    // Animate ocean wave shimmer
    this.oceanMap.offset.y -= dt * 0.09;
    this.oceanBump.offset.y -= dt * 0.14;

    // Update NPC Traffic Cars
    for (const npc of this.npcCars) {
      npc.t += npc.speed * dt;
      if (npc.t > 0.98) npc.t = 0.02;
      if (npc.t < 0.02) npc.t = 0.98;

      const p = this.roadCurve.getPointAt(npc.t);
      const tan = this.roadCurve.getTangentAt(npc.t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      const pos = p.clone().addScaledVector(right, npc.laneOffset);
      npc.group.position.copy(pos);

      const lookDir = npc.speed > 0 ? -1 : 1;
      npc.group.lookAt(pos.clone().addScaledVector(tan, lookDir * 5));
    }

    // Update NPC Pedestrians
    for (const ped of this.pedestrians) {
      ped.baseT += ped.walkSpeed * dt;
      if (ped.baseT > 0.97) ped.baseT = 0.03;
      if (ped.baseT < 0.03) ped.baseT = 0.97;

      const p = this.roadCurve.getPointAt(ped.baseT);
      const tan = this.roadCurve.getTangentAt(ped.baseT).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      const pos = p.clone().addScaledVector(right, ped.sideOffset);
      pos.y = 0.14;
      ped.group.position.copy(pos);

      const walkDir = ped.walkSpeed >= 0 ? 1 : -1;
      ped.group.lookAt(pos.clone().addScaledVector(tan, walkDir * 3));

      const swing = Math.sin(elapsed * 6.5 + ped.phase) * 0.45;
      ped.leftLeg.rotation.x = swing;
      ped.rightLeg.rotation.x = -swing;
      ped.leftArm.rotation.x = -swing * 0.7;
      ped.rightArm.rotation.x = swing * 0.7;
    }

    // Player Car movement & smooth NPC Overtake Logic
    const prevT = this.currentT;
    this.currentT = THREE.MathUtils.lerp(this.currentT, this.targetT, 0.09);
    const deltaT = this.currentT - prevT;
    this.velocity = THREE.MathUtils.lerp(this.velocity, deltaT / Math.max(dt, 0.008), 0.16);

    if (this.steerInput !== 0) {
      this.baseLaneOffset = THREE.MathUtils.clamp(
        this.baseLaneOffset + this.steerInput * dt * 6.8,
        -4.3,
        4.3
      );
    }

    // Check ahead/beside for any NPC car ONLY when player is actively moving (prevents jitter when stopped!)
    let desiredLane = this.baseLaneOffset;
    let overtakeRoll = 0;

    if (Math.abs(this.velocity) > 0.004) {
      for (const npc of this.npcCars) {
        const tDiff = Math.abs(this.currentT - npc.t);
        const laneDiff = Math.abs(this.laneOffset - npc.laneOffset);
        if (tDiff < 0.036 && laneDiff < 2.2) {
          desiredLane = npc.laneOffset > 0 ? -0.9 : 1.1;
          overtakeRoll = npc.laneOffset > 0 ? 0.045 : -0.045;
          break;
        }
      }
    }

    const prevLane = this.laneOffset;
    this.laneOffset = THREE.MathUtils.lerp(this.laneOffset, desiredLane, 0.1);
    const lateralSpeed = (this.laneOffset - prevLane) / Math.max(dt, 0.008);

    const roadPos = this.roadCurve.getPointAt(this.currentT);
    const lookT = Math.min(0.999, this.currentT + 0.014);
    const nextRoadPos = this.roadCurve.getPointAt(lookT);
    const tangent = this.roadCurve.getTangentAt(this.currentT).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();

    const playerPos = roadPos.clone().addScaledVector(right, this.laneOffset);
    const laneNextPos = nextRoadPos.clone().addScaledVector(right, this.laneOffset);

    const mph = Math.min(165, Math.round(Math.abs(this.velocity) * 2400));
    const dir: 'DRIVE' | 'REVERSE' | 'PARK' =
      mph < 2 ? 'PARK' : this.velocity >= 0 ? 'DRIVE' : 'REVERSE';
    this.callbacks.onSpeedChange(mph, dir);

    this.carGroup.position.copy(playerPos);
    this.carGroup.lookAt(laneNextPos);
    this.carBody.rotation.y = Math.PI;
    this.carBody.rotation.z = THREE.MathUtils.lerp(
      this.carBody.rotation.z,
      overtakeRoll - this.steerInput * 0.045,
      0.12
    );

    this.allWheels.forEach((w) => {
      w.rotation.x -= deltaT * 190;
    });

    // Nearest stop detection
    let nearest: RoadStop | null = null;
    let minDist = Infinity;
    for (const stop of ROAD_STOPS) {
      const d = Math.abs(this.currentT - stop.t);
      if (d < minDist) {
        minDist = d;
        nearest = stop;
      }
    }
    const active = minDist < 0.055 ? nearest : null;
    if ((active?.id ?? null) !== this.activeStopId) {
      this.activeStopId = active?.id ?? null;
    }
    this.callbacks.onStopChange(active, this.currentT);

    const desiredFocusYaw =
      active?.side === 'left' ? -0.18 : active?.side === 'right' ? 0.18 : 0;
    this.focusSideYaw = THREE.MathUtils.lerp(this.focusSideYaw, desiredFocusYaw, 0.06);

    const wheelSteer = THREE.MathUtils.clamp(-lateralSpeed * 0.05 - this.steerInput * 0.25, -0.35, 0.35);
    this.frontWheels.forEach((fw) => {
      fw.rotation.y = THREE.MathUtils.lerp(fw.rotation.y, wheelSteer, 0.15);
    });

    const tailColor = this.velocity < -0.0005 ? 0xff4d6d : 0xb8002e;
    this.taillights.forEach((t) => {
      (t.material as THREE.MeshBasicMaterial).color.setHex(tailColor);
    });

    const isMobile = window.innerWidth < 768;
    const camBack = isMobile ? 9.6 : 8.2;
    const camHeight = isMobile ? 3.8 : 3.1;

    const highwayCamPos = playerPos
      .clone()
      .addScaledVector(tangent, -camBack)
      .addScaledVector(right, -this.focusSideYaw * 7)
      .add(new THREE.Vector3(0, camHeight, 0));
    const highwayCamLook = playerPos
      .clone()
      .addScaledVector(tangent, 12)
      .addScaledVector(right, this.focusSideYaw * 12)
      .add(new THREE.Vector3(0, 1.35, 0));

    this.camera.position.lerp(highwayCamPos, 0.12);
    this.camera.lookAt(highwayCamLook);

    this.renderer.render(this.scene, this.camera);
  };

  public destroy() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.dispose();
  }
}
