import './style.css';
import {
  ABOUT_DATA,
  CONTACT_DATA,
  CREW,
  EVENTS,
  GENERAL_INSTRUCTIONS,
  HERO_DATA,
  LOADING_TIPS,
  REGISTER_TEXT,
  ROAD_STOPS,
  RoadStop,
} from './data/festData';
import { LeonidaWorld } from './scene/LeonidaWorld';
import { ViceRadio } from './audio/ViceRadio';
import { supabase } from './lib/supabase';

const app = document.querySelector<HTMLDivElement>('#app')!;

if ('scrollRestoration' in history) {
  history.scrollRestoration = 'manual';
}
window.scrollTo(0, 0);

app.innerHTML = `
  <div id="scroll-track"></div>
  <canvas id="scene-canvas"></canvas>
  <div class="vignette-overlay"></div>

  <!-- GTA 6 Official Launch Screen Style -->
  <div id="loading-screen">
    <div class="gta6-sunset-bg"></div>
    <svg class="gta6-palms" viewBox="0 0 1440 420" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path d="M0,420 L0,330 Q180,300 360,340 T720,320 T1080,350 T1440,310 L1440,420 Z" fill="#090314" opacity="0.85"/>
      <path d="M95,355 Q115,240 135,155 L146,158 Q125,245 110,355 Z" fill="#070210"/>
      <path d="M138,158 Q80,120 35,155 Q88,142 135,165 Q95,180 65,215 Q108,185 138,168 Q175,195 215,210 Q182,175 144,162 Q195,135 235,152 Q185,120 138,158 Z" fill="#070210"/>
      <path d="M1325,360 Q1305,230 1280,135 L1268,138 Q1292,235 1310,360 Z" fill="#070210"/>
      <path d="M1275,138 Q1215,105 1170,145 Q1225,125 1272,146 Q1230,175 1200,205 Q1245,172 1276,152 Q1320,180 1365,195 Q1325,158 1282,144 Q1340,115 1385,132 Q1330,98 1275,138 Z" fill="#070210"/>
    </svg>

    <div class="loading-top">
      <span class="loading-college">SHREE DEVI COLLEGE OF INFORMATION SCIENCE</span>
      <span class="loading-build">LEONIDA // 26-27</span>
    </div>

    <div class="gta6-center-lockup">
      <div class="gta6-kicker">GRAND TECHNICAL FEST</div>
      <div class="gta6-logo-stack">
        <div class="gta6-wordmark">TECHFIESTA</div>
        <div class="gta6-numeral">26–27</div>
      </div>
      <p class="gta6-tagline">${HERO_DATA.subtitle}</p>
      <div id="enter-wrap" class="enter-wrap" style="display:none;">
        <button class="btn-enter-gta" id="btn-enter-leonida">
          <span class="btn-enter-dot"></span>
          START ENGINE &amp; ENTER LEONIDA
        </button>
        <div class="enter-hint">FULLSCREEN • V8 COLD START • FLOWER IN A HURRICANE</div>
      </div>
    </div>

    <div class="loading-bottom">
      <div class="loading-tip-row">
        <span class="tip-pill">TIP</span>
        <span class="loading-tip" id="loading-tip">${LOADING_TIPS[0].replace('Tip: ', '')}</span>
      </div>
      <div class="loading-bar-wrap">
        <div class="loading-bar-fill" id="loading-bar"></div>
      </div>
      <div class="loading-status-row">
        <span style="display:inline-flex; align-items:center; gap:0.5rem;">
          <span class="gta-spinner"></span>
          <span id="loading-status-text">LOADING LEONIDA...</span>
        </span>
        <span id="loading-pct">0%</span>
      </div>
    </div>
  </div>

  <!-- Top HUD -->
  <header class="top-hud">
    <div class="brand-pill" id="brand-home">
      <div>
        <div class="brand-logo">TECHFIESTA <span class="brand-year">26-27</span></div>
        <div class="brand-sub">Shree Devi College of Info Science</div>
      </div>
    </div>

    <nav class="nav-pills">
      <button class="nav-pill" data-jump="web-designing">MISSIONS</button>
      <button class="nav-pill" data-jump="rules">RULES</button>
      <button class="nav-pill" data-jump="about">CONTACT</button>
      <button class="nav-pill" data-jump="crew">CREW</button>
    </nav>

    <div class="top-right-actions">
      <button class="radio-pill" id="btn-radio" title="GTA 6 - Flower In A Hurricane">
        <span class="radio-bars"><span></span><span></span><span></span></span>
        <span id="radio-label">FLOWER IN A HURRICANE</span>
      </button>
      <button class="mobile-menu-btn" id="btn-mobile-menu" aria-label="Open Menu">☰ MENU</button>
      <button class="hud-cta" id="btn-register-top">REGISTER</button>
    </div>
  </header>

  <!-- Mobile Navigation Bottom Sheet -->
  <div class="mobile-nav-drawer" id="mobile-nav-drawer">
    <div class="mobile-nav-panel" id="mobile-nav-panel">
      <div class="sheet-handle"></div>
      <div class="mobile-nav-header">
        <span class="mobile-nav-kicker">LEONIDA GPS • STOPS</span>
        <button class="mobile-nav-close" id="mobile-nav-close" aria-label="Close Menu">✕</button>
      </div>
      <div class="mobile-nav-grid" id="mobile-nav-grid">
        ${ROAD_STOPS.map(
  (s) => `
          <button class="mobile-nav-item" data-mobile-jump="${s.id}">
            <span class="mobile-nav-name">${s.label}</span>
          </button>`
).join('')}
      </div>
      <div class="mobile-nav-footer">
        <button class="btn-primary mobile-nav-reg" id="mobile-nav-reg-btn">REGISTER NOW</button>
      </div>
    </div>
  </div>

  <!-- Hero Overlay -->
  <section id="hero-overlay">
    <div class="hero-kicker">${HERO_DATA.presentedBy}</div>
    <h1 class="hero-title">${HERO_DATA.title}</h1>
    <p class="hero-sub">${HERO_DATA.subtitle}</p>
    <div class="hero-actions">
      <button class="btn-primary" id="btn-hero-register">REGISTER NOW</button>
      <button class="btn-secondary" id="btn-hero-explore">EXPLORE MISSIONS</button>
    </div>
    <div class="scroll-cue">
      <span>SCROLL / SWIPE TO DRIVE • A / D TO STEER</span>
      <span>▼</span>
    </div>
  </section>

  <div class="console-backdrop" id="console-backdrop"></div>
  <!-- Smooth Floating Interactive Event Console (No teleportation, no round walls) -->
  <aside class="event-console side-left" id="event-console">
    <div class="sheet-handle" id="console-handle"></div>
    <div class="console-top">
      <span class="console-kicker" id="console-kicker">LEFT SIDE • MISSION</span>
      <div class="console-nav">
        <button class="console-arrow" id="console-prev" title="Previous Stop" aria-label="Previous Stop">◀</button>
        <button class="console-arrow" id="console-next" title="Next Stop" aria-label="Next Stop">▶</button>
        <button class="console-arrow" id="console-toggle" title="Collapse / Expand">More</button>
      </div>
    </div>
    <div class="console-header-row">
      <div class="console-headings">
        <h2 class="console-title" id="console-title">WEB DESIGNING</h2>
        <p class="console-tagline" id="console-tagline">Fix it. Build it. Present it.</p>
      </div>
      <button class="btn-primary console-mini-reg" id="console-mini-reg">Register</button>
    </div>
    <div class="console-tabs" id="console-tabs"></div>
    <div class="console-body" id="console-body"></div>
    <div class="console-footer" id="console-footer">
      <button class="btn-primary" id="console-reg-btn" style="flex:1; padding:0.55rem 1rem; font-size:1.05rem;">REGISTER NOW</button>
    </div>
  </aside>

  <!-- Bottom HUD -->
  <div class="bottom-hud" id="bottom-hud">
    <div class="minimap-box">
      <div class="minimap-header">
        <span>LEONIDA GPS MAP</span>
        <span id="gps-pct">0%</span>
      </div>
      <svg viewBox="0 0 180 120" style="width:100%; height:92px; border-radius:8px; background:#0d1326 url('/textures/miami-map.jpg') center/cover no-repeat; margin-bottom:0.4rem; border:1px solid rgba(255,255,255,0.18);">
        <!-- Ocean & Beach -->
        <rect x="125" y="0" width="55" height="120" fill="#0a2b4a" />
        <rect x="115" y="0" width="10" height="120" fill="#4f3e38" />
        <!-- City Blocks -->
        <rect x="10" y="10" width="32" height="22" rx="3" fill="#1b1530" />
        <rect x="14" y="42" width="28" height="26" rx="3" fill="#1b1530" />
        <rect x="12" y="78" width="30" height="28" rx="3" fill="#1b1530" />
        <!-- Winding Highway -->
        <path d="M 80 112 C 95 90, 62 72, 92 52 C 110 38, 66 22, 82 8" fill="none" stroke="#3b364d" stroke-width="10" stroke-linecap="round" />
        <path d="M 80 112 C 95 90, 62 72, 92 52 C 110 38, 66 22, 82 8" fill="none" stroke="#eab308" stroke-width="1.2" stroke-dasharray="4 3" />
        <!-- Live Player Blip -->
        <circle id="map-player-dot" cx="80" cy="110" r="4.5" fill="#00f0ff" stroke="#ffffff" stroke-width="1.5" />
      </svg>
      <div class="minimap-track">
        ${ROAD_STOPS.map(
  (s) => `
          <button class="minimap-stop" data-stop-id="${s.id}" data-t="${s.t}">
            <span class="blip"></span>
            <span>${s.label}</span>
          </button>`
).join('')}
      </div>
    </div>

    <div class="mobile-drive-controls">
      <button class="drive-btn" id="btn-steer-left">◀</button>
      <button class="drive-btn" id="btn-prev-stop">PREV</button>
      <button class="drive-btn" id="btn-next-stop">NEXT</button>
      <button class="drive-btn" id="btn-steer-right">▶</button>
    </div>

    <div class="speedo-box" id="speedo-box">
      <div class="speed-val" id="speed-val">00</div>
      <div class="speed-unit">MPH • <span id="gear-val">PARK</span></div>
      <div class="zone-label" id="zone-label">START / HERO</div>
    </div>
  </div>

  <!-- End-of-Road Cinematic GTA Finale Card + Watermark Strip -->
  <footer class="end-footer" id="end-footer">
    <div class="finale-card">
      <div class="finale-badge">MISSION COMPLETE • LEONIDA PLAZA</div>
      <h3 class="footer-heading">${REGISTER_TEXT.heading}</h3>
      <p class="footer-sub">${REGISTER_TEXT.subtext}</p>
      <p class="footer-meta">${CONTACT_DATA.venue} • ${CONTACT_DATA.email}</p>
      <div class="footer-actions">
        <button class="btn-primary" id="footer-reg-btn">REGISTER NOW</button>
        <button class="btn-secondary" id="footer-top-btn">DRIVE TO START</button>
      </div>
    </div>
    <div class="footer-strip">
      <span class="footer-copy">${CONTACT_DATA.footer}</span>
      <span class="footer-watermark-tag">TECHFIESTA 26-27 • LEONIDA</span>
    </div>
  </footer>

  <!-- Registration Modal (Tactical Checklist Layout, No Dept Box) -->
  <div class="modal-backdrop" id="register-modal">
    <div class="modal-panel reg-tactical-panel">
      <button class="modal-close" id="reg-close" aria-label="Close">✕</button>
      <h2 class="reg-hero-title">JOIN THE <span>HEIST</span></h2>
      <p class="reg-sub-protocol">${REGISTER_TEXT.subtext}</p>

      <form class="reg-form" id="reg-form" novalidate>
        <div class="form-row">
          <div class="form-field">
            <label for="reg-p1">NAME</label>
            <input id="reg-p1" type="text" placeholder="Your full name" required />
          </div>
          <div class="form-field">
            <label for="reg-regno">REGISTER NO</label>
            <input id="reg-regno" type="text" placeholder="e.g. U05IS25S001" required />
          </div>
        </div>

        <div class="form-row">
          <div class="form-field">
            <label for="reg-year">YEAR</label>
            <select id="reg-year" required>
              <option value="1">1st Year</option>
              <option value="2">2nd Year</option>
              <option value="3">3rd Year</option>
            </select>
          </div>
          <div class="form-field">
            <label for="reg-phone">PHONE NO</label>
            <input id="reg-phone" type="tel" placeholder="10-digit mobile number" required />
          </div>
        </div>

        <div class="teammate-box">
          <label class="checkbox-row" style="margin-bottom:0.75rem;">
            <input type="checkbox" id="reg-has-teammate" checked />
            <span style="font-family:var(--font-mono); font-size:0.76rem; letter-spacing:0.1em;">ADD TEAMMATE (REQUIRED FOR LAUNCHPAD)</span>
          </label>
          <div class="form-row" id="teammate-fields">
            <div class="form-field">
              <label for="reg-p2">TEAMMATE NAME</label>
              <input id="reg-p2" type="text" placeholder="Teammate full name" />
            </div>
            <div class="form-field">
              <label for="reg-p2-regno">TEAMMATE REGISTER NO</label>
              <input id="reg-p2-regno" type="text" placeholder="e.g. U05IS25S002" />
            </div>
          </div>
        </div>

        <div class="form-field">
          <label>SELECT MISSIONS (CHECK ALL THAT APPLY)</label>
          <div class="missions-checklist">
            <div class="missions-phase-header">PHASE 1: LEONIDA EVENTS</div>
            ${EVENTS.map(
  (ev, idx) => `
              <label class="mission-check-item">
                <input type="checkbox" name="reg-missions" value="${ev.id}" ${idx === 0 ? 'checked' : ''} />
                <span>${ev.name}</span>
              </label>`
).join('')}
          </div>
        </div>

        <div class="form-status" id="reg-status"></div>

        <button type="submit" class="btn-angled-submit">${REGISTER_TEXT.button}</button>
      </form>
    </div>
  </div>
`;

// ================= RADIO (GTA 6 SYNTHWAVE) =================
const btnRadio = document.getElementById('btn-radio')!;
const radioLabel = document.getElementById('radio-label')!;
const radio = new ViceRadio((playing) => {
  btnRadio.classList.toggle('playing', playing);
  const isPhone = window.innerWidth <= 768;
  radioLabel.textContent = playing
    ? isPhone
      ? 'MUSIC ON'
      : 'VICE FM • PLAYING'
    : isPhone
    ? 'MUSIC'
    : 'FLOWER IN A HURRICANE';
});

let audioUnlocked = false;
const unlockAudioOnce = () => {
  if (audioUnlocked) return;
  audioUnlocked = true;
  radio.start();
  window.removeEventListener('click', unlockAudioOnce);
  window.removeEventListener('keydown', unlockAudioOnce);
};
// Use click/keydown (not touchstart/pointerdown) so mobile browsers honor the activation gesture
window.addEventListener('click', unlockAudioOnce, { passive: true });
window.addEventListener('keydown', unlockAudioOnce, { passive: true });

btnRadio.addEventListener('click', (e) => {
  e.stopPropagation();
  audioUnlocked = true;
  radio.toggle();
});

// ================= LOADING SCREEN =================
const loadingScreen = document.getElementById('loading-screen')!;
const loadingBar = document.getElementById('loading-bar')!;
const loadingPct = document.getElementById('loading-pct')!;
const loadingTip = document.getElementById('loading-tip')!;
const enterWrap = document.getElementById('enter-wrap')!;
const btnEnterLeonida = document.getElementById('btn-enter-leonida')!;

let tipIdx = 0;
const tipTimer = setInterval(() => {
  tipIdx = (tipIdx + 1) % LOADING_TIPS.length;
  loadingTip.textContent = LOADING_TIPS[tipIdx].replace('Tip: ', '');
}, 1400);

let loadPct = 0;
let carAssetsReady = false;
const statusText = document.getElementById('loading-status-text')!;

const finishLoading = () => {
  loadPct = 100;
  loadingBar.style.width = '100%';
  loadingPct.textContent = '100%';
  statusText.textContent = 'READY TO LAUNCH';
  enterWrap.style.display = 'block';
};

const loadTimer = setInterval(() => {
  const cap = carAssetsReady ? 100 : 92;
  loadPct = Math.min(cap, loadPct + 7);
  loadingBar.style.width = `${loadPct}%`;
  loadingPct.textContent = `${loadPct}%`;
  if (loadPct >= 100) {
    clearInterval(loadTimer);
    finishLoading();
  }
}, 120);

// Safety fallback so ultra-slow networks never stall forever
setTimeout(() => {
  if (!carAssetsReady) {
    carAssetsReady = true;
    clearInterval(loadTimer);
    finishLoading();
  }
}, 15000);

btnEnterLeonida.addEventListener('click', () => {
  clearInterval(tipTimer);
  audioUnlocked = true;
  radio.playEngineStart();
  // Call start() synchronously in click handler so mobile browsers allow autoplay!
  radio.start(850);
  window.scrollTo(0, 0);
  world.setScrollProgress(0);
  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => { });
  }
  loadingScreen.classList.add('hidden');
});

// ================= 3D WORLD & HUD =================
const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const heroOverlay = document.getElementById('hero-overlay')!;
const eventConsole = document.getElementById('event-console')!;
const consoleKicker = document.getElementById('console-kicker')!;
const consoleTitle = document.getElementById('console-title')!;
const consoleTagline = document.getElementById('console-tagline')!;
const consoleTabs = document.getElementById('console-tabs')!;
const consoleBody = document.getElementById('console-body')!;
const consoleRegBtn = document.getElementById('console-reg-btn')!;
const speedoBox = document.getElementById('speedo-box')!;
const speedVal = document.getElementById('speed-val')!;
const gearVal = document.getElementById('gear-val')!;
const zoneLabel = document.getElementById('zone-label')!;
const gpsPct = document.getElementById('gps-pct')!;
const regModal = document.getElementById('register-modal')!;
const endFooter = document.getElementById('end-footer')!;
const hasTeammateCheck = document.getElementById('reg-has-teammate') as HTMLInputElement;
const teammateFields = document.getElementById('teammate-fields')!;
const regYearSelect = document.getElementById('reg-year') as HTMLSelectElement;
const regNoInput = document.getElementById('reg-regno') as HTMLInputElement;

const updateRegNoPlaceholder = () => {
  const prefix = regYearSelect.value === '3' ? 'U05IS24S0' : 'U05IS25S0';
  regNoInput.placeholder = `e.g. ${prefix}001`;
};
regYearSelect.addEventListener('change', updateRegNoPlaceholder);
updateRegNoPlaceholder();

hasTeammateCheck.addEventListener('change', () => {
  teammateFields.style.display = hasTeammateCheck.checked ? 'grid' : 'none';
});

let currentStopIndex = 0;
let activeConsoleStopId: string | null = null;
let prevMph = 0;
let lastHeroT = -1;
let lastGpsPctStr = '';
let lastDotCx = '';
let lastDotCy = '';
let lastEndVisible: boolean | null = null;
let lastZoneText = '';
let lastMinimapStopId: string | null | undefined = undefined;
let lastSpeedStr = '';
let lastGearStr = '';

const mapPlayerDot = document.getElementById('map-player-dot');
const minimapStopBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.minimap-stop'));

const world = new LeonidaWorld(canvas, {
  onCarReady: () => {
    carAssetsReady = true;
    if (loadPct >= 90) {
      clearInterval(loadTimer);
      finishLoading();
    }
  },
  onSpeedChange: (mph, dir) => {
    const mphStr = String(mph).padStart(2, '0');
    if (mphStr !== lastSpeedStr) {
      lastSpeedStr = mphStr;
      speedVal.textContent = mphStr;
    }
    if (dir !== lastGearStr) {
      lastGearStr = dir;
      gearVal.textContent = dir;
    }
    radio.updateEngine(mph, mph < prevMph - 1);
    prevMph = mph;
  },
  onCollision: () => {
    radio.playCollisionThud();
    speedoBox.classList.add('impact');
    setTimeout(() => speedoBox.classList.remove('impact'), 260);
  },
  onStopChange: (stop, progress) => {
    const pctStr = `${Math.round(progress * 100)}%`;
    if (pctStr !== lastGpsPctStr) {
      lastGpsPctStr = pctStr;
      gpsPct.textContent = pctStr;
    }

    // Update live player dot on GTA GPS Map only when coordinates change
    if (mapPlayerDot) {
      const cx = (82 + Math.sin(progress * Math.PI * 3.2) * 14).toFixed(1);
      const cy = (110 - progress * 100).toFixed(1);
      if (cx !== lastDotCx) {
        lastDotCx = cx;
        mapPlayerDot.setAttribute('cx', cx);
      }
      if (cy !== lastDotCy) {
        lastDotCy = cy;
        mapPlayerDot.setAttribute('cy', cy);
      }
    }

    // Scroll-driven 3D fly-through zoom (GPU-friendly scale & cached DOM updates)
    const heroT = Math.min(1, Math.max(0, (progress - 0.015) / 0.075));
    if (Math.abs(heroT - lastHeroT) > 0.015) {
      lastHeroT = heroT;
      if (heroT >= 0.85) {
        heroOverlay.classList.add('hidden');
        heroOverlay.style.opacity = '0';
        heroOverlay.style.transform = 'translate3d(0,0,0) scale(1.28)';
      } else {
        heroOverlay.classList.remove('hidden');
        const scale = 1 + heroT * 0.28;
        const opacity = 1 - Math.pow(heroT, 1.35);
        heroOverlay.style.opacity = opacity.toFixed(2);
        heroOverlay.style.transform = `translate3d(0,0,0) scale(${scale.toFixed(3)})`;
      }
    }

    const endVisible = progress >= 0.945;
    if (endVisible !== lastEndVisible) {
      lastEndVisible = endVisible;
      if (endVisible) {
        endFooter.classList.add('visible');
        eventConsole.classList.remove('visible');
      } else {
        endFooter.classList.remove('visible');
      }
    }

    if (stop) {
      const idx = ROAD_STOPS.findIndex((s) => s.id === stop.id);
      if (idx !== -1) currentStopIndex = idx;
    }
    const nextZoneText = stop ? stop.label : 'LEONIDA HIGHWAY';
    if (nextZoneText !== lastZoneText) {
      lastZoneText = nextZoneText;
      zoneLabel.textContent = nextZoneText;
    }

    const stopId = stop?.id ?? null;
    if (stopId !== lastMinimapStopId) {
      lastMinimapStopId = stopId;
      for (const btn of minimapStopBtns) {
        btn.classList.toggle('active', btn.dataset.stopId === stopId);
      }
    }

    if (!stop || stop.id === 'hero') {
      activeConsoleStopId = null;
      eventConsole.classList.remove('visible');
      document.body.classList.remove('mobile-card-visible');
      return;
    }

    document.body.classList.add('mobile-card-visible');
    if (stop.id !== activeConsoleStopId) {
      activeConsoleStopId = stop.id;
      renderEventConsole(stop);
    }
  },
  onSelectStop: (stopId) => {
    const stop = ROAD_STOPS.find((s) => s.id === stopId);
    if (stop) {
      scrollToT(stop.t);
      if (window.innerWidth <= 768) {
        setEventSheetOpen(true);
      }
    }
  },
});

function scrollToT(t: number) {
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  window.scrollTo({ top: maxScroll * t, behavior: 'smooth' });
}

window.addEventListener(
  'scroll',
  () => {
    if (isMobileSheetOpen()) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = window.scrollY / maxScroll;
    world.setScrollProgress(progress);
  },
  { passive: true }
);

// ================= SMOOTH INTERACTIVE EVENT CONSOLE (NO ROUND DETAILS) =================
interface ConsoleTab {
  label: string;
  html: string;
}

function setConsoleTabs(tabs: ConsoleTab[]) {
  consoleTabs.innerHTML = tabs
    .map((t, i) => `<button class="console-tab ${i === 0 ? 'active' : ''}" data-tab="${i}">${t.label}</button>`)
    .join('');
  consoleBody.innerHTML = tabs[0].html;
  consoleBody.scrollTop = 0;
  const single = tabs.length < 2;
  consoleTabs.style.display = single ? 'none' : '';
  // On phones the card already shows the overview, so "More" is only needed for extra tabs
  eventConsole.classList.toggle('single-tab', single);

  consoleTabs.querySelectorAll<HTMLButtonElement>('.console-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      consoleTabs.querySelectorAll('.console-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const idx = parseInt(btn.dataset.tab || '0', 10);
      consoleBody.innerHTML = tabs[idx].html;
    });
  });
}

function renderEventConsole(stop: RoadStop) {
  eventConsole.classList.remove('side-left', 'side-right');
  eventConsole.classList.add(stop.side === 'left' ? 'side-left' : 'side-right');
  if (window.innerWidth <= 768 && !isSheetOpenState) {
    eventConsole.classList.add('collapsed');
  }
  updateToggleBtn();
  const miniRegBtn = document.getElementById('console-mini-reg')!;

  const sideText = stop.side === 'left' ? 'LEFT SIDE' : stop.side === 'right' ? 'RIGHT SIDE' : 'FINAL STOP';
  const ev = EVENTS.find((e) => e.id === stop.id);

  if (ev) {
    consoleKicker.textContent = `${sideText} • EVENT`;
    consoleTitle.textContent = ev.name;
    consoleTagline.textContent = ev.tagline;
    consoleRegBtn.style.display = 'block';
    consoleRegBtn.textContent = 'REGISTER FOR THIS EVENT';
    consoleRegBtn.onclick = () => openRegisterModal(ev.id);
    miniRegBtn.style.display = 'inline-flex';
    miniRegBtn.onclick = () => openRegisterModal(ev.id);

    const tabs: ConsoleTab[] = [
      {
        label: 'OVERVIEW',
        html: `
          <p>${ev.description}</p>
          <div class="console-meta">
            <span class="meta-chip">Team: ${ev.teamSize}</span>
            ${ev.duration ? `<span class="meta-chip">Duration: ${ev.duration}</span>` : ''}
          </div>
        `,
      },
    ];

    if (ev.rules) {
      tabs.push({
        label: 'RULES',
        html: `<ol>${ev.rules.map((r) => `<li>${r}</li>`).join('')}</ol>`,
      });
    }

    if (ev.importantInstructions || ev.beforeYouArrive) {
      const list = ev.importantInstructions || ev.beforeYouArrive || [];
      tabs.push({
        label: 'INFO',
        html: `<ul>${list.map((i) => `<li>${i}</li>`).join('')}</ul>`,
      });
    }

    setConsoleTabs(tabs);
    eventConsole.classList.add('visible');
    return;
  }

  if (stop.id === 'about') {
    consoleKicker.textContent = `${sideText} • ABOUT & CONTACT`;
    consoleTitle.textContent = ABOUT_DATA.heading;
    consoleTagline.textContent = 'Shree Devi College of Information Science';
    consoleRegBtn.style.display = 'none';
    miniRegBtn.style.display = 'none';
    setConsoleTabs([
      { label: 'ABOUT', html: `<p>${ABOUT_DATA.body}</p>` },
      {
        label: 'CONTACT',
        html: `<ul>${CONTACT_DATA.coordinators.map((c) => `<li>${c}</li>`).join('')}<li>${CONTACT_DATA.email}</li><li>${CONTACT_DATA.venue}</li></ul>`,
      },
    ]);
  } else if (stop.id === 'upcoming-event') {
    consoleKicker.textContent = `${sideText} • COMING SOON`;
    consoleTitle.textContent = 'Upcoming Competition';
    consoleTagline.textContent = 'Details dropping soon in Leonida.';
    consoleRegBtn.style.display = 'none';
    setConsoleTabs([
      {
        label: 'TEASER',
        html: `<p>A new competition is being prepared for Techfiesta 26-27. Rules, format, and registration will be announced soon!</p>`,
      },
    ]);
  } else if (stop.id === 'crew') {
    consoleKicker.textContent = `${sideText} • CHARACTERS`;
    consoleTitle.textContent = 'Meet the Crew';
    consoleTagline.textContent = 'The faces of Techfiesta 26-27';
    consoleRegBtn.style.display = 'none';
    miniRegBtn.style.display = 'none';
    setConsoleTabs([
      {
        label: 'CREW',
        html: `<div class="crew-mini-grid">${CREW.map(
          (c) => `<div class="crew-mini-card" style="border-left:3px solid ${c.color};"><strong>${c.role}</strong><div style="font-size:0.75rem;color:var(--muted);">${c.desc}</div></div>`
        ).join('')}</div>`,
      },
    ]);
  } else if (stop.id === 'rules') {
    consoleKicker.textContent = `${sideText} • GUIDELINES`;
    consoleTitle.textContent = 'General Instructions';
    consoleTagline.textContent = 'All Events';
    consoleRegBtn.style.display = 'none';
    miniRegBtn.style.display = 'none';
    setConsoleTabs([
      {
        label: 'RULES',
        html: `<ul>${GENERAL_INSTRUCTIONS.map((g) => `<li>${g}</li>`).join('')}</ul>`,
      },
    ]);
  } else if (stop.id === 'register') {
    consoleKicker.textContent = 'FINAL STOP • GARAGE';
    consoleTitle.textContent = REGISTER_TEXT.heading;
    consoleTagline.textContent = 'Registration is free.';
    consoleRegBtn.style.display = 'block';
    consoleRegBtn.textContent = 'OPEN REGISTRATION';
    consoleRegBtn.onclick = () => openRegisterModal();
    miniRegBtn.style.display = 'inline-flex';
    miniRegBtn.onclick = () => openRegisterModal();
    setConsoleTabs([
      { label: 'JOIN', html: `<p>${REGISTER_TEXT.subtext}</p>` },
    ]);
  }

  eventConsole.classList.add('visible');
}

function openRegisterModal(preselectEventId?: string) {
  if (preselectEventId) {
    document.querySelectorAll<HTMLInputElement>('input[name="reg-missions"]').forEach((cb) => {
      cb.checked = cb.value === preselectEventId;
    });
  }
  regModal.classList.add('open');
  world.setPaused(true);
}

function closeRegisterModal() {
  regModal.classList.remove('open');
  world.setPaused(false);
}

// ================= CONTROLS & STEERING =================
document.getElementById('reg-close')!.addEventListener('click', closeRegisterModal);
regModal.addEventListener('click', (e) => {
  if (e.target === regModal) closeRegisterModal();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeRegisterModal();
  } else if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') {
    world.setSteerInput(-1);
  } else if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') {
    world.setSteerInput(1);
  }
});

window.addEventListener('keyup', (e) => {
  if (['a', 'A', 'd', 'D', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    world.setSteerInput(0);
  }
});

const bindSteerBtn = (id: string, dir: number) => {
  const el = document.getElementById(id)!;
  el.addEventListener('pointerdown', () => world.setSteerInput(dir));
  el.addEventListener('pointerup', () => world.setSteerInput(0));
  el.addEventListener('pointerleave', () => world.setSteerInput(0));
};
bindSteerBtn('btn-steer-left', -1);
bindSteerBtn('btn-steer-right', 1);

const goPrevStop = () => {
  currentStopIndex = Math.max(0, currentStopIndex - 1);
  scrollToT(ROAD_STOPS[currentStopIndex].t);
};
const goNextStop = () => {
  currentStopIndex = Math.min(ROAD_STOPS.length - 1, currentStopIndex + 1);
  scrollToT(ROAD_STOPS[currentStopIndex].t);
};

const consoleToggleBtn = document.getElementById('console-toggle')!;
const consoleBackdrop = document.getElementById('console-backdrop')!;
const mobileNavDrawer = document.getElementById('mobile-nav-drawer')!;
const mobileNavPanel = document.getElementById('mobile-nav-panel')!;
const mobileNavItems = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mobile-jump]'));

let isSheetOpenState = false;
let pushedSheetHistory = false;

function isMobileSheetOpen(): boolean {
  return (
    window.innerWidth <= 768 &&
    (!eventConsole.classList.contains('collapsed') && eventConsole.classList.contains('visible') ||
      mobileNavDrawer.classList.contains('open'))
  );
}

function syncBodyScrollLock() {
  const locked = isMobileSheetOpen();
  document.documentElement.classList.toggle('sheet-scroll-locked', locked);
  document.body.classList.toggle('sheet-scroll-locked', locked);
}

function updateToggleBtn() {
  const isCollapsed = eventConsole.classList.contains('collapsed');
  if (window.innerWidth <= 768) {
    consoleToggleBtn.textContent = isCollapsed ? 'More' : '✕';
  } else {
    consoleToggleBtn.textContent = isCollapsed ? '▸' : '▾';
  }
}

function setEventSheetOpen(open: boolean, fromPopState = false) {
  if (window.innerWidth > 768) {
    eventConsole.classList.toggle('collapsed', !open);
    updateToggleBtn();
    return;
  }
  isSheetOpenState = open;
  eventConsole.classList.toggle('collapsed', !open);
  consoleBackdrop.classList.toggle('open', open);
  updateToggleBtn();
  syncBodyScrollLock();

  if (open && !pushedSheetHistory) {
    pushedSheetHistory = true;
    history.pushState({ mobileSheet: 'event' }, '');
  } else if (!open && pushedSheetHistory && !fromPopState && !mobileNavDrawer.classList.contains('open')) {
    pushedSheetHistory = false;
    history.back();
  }
}

function setMenuSheetOpen(open: boolean, fromPopState = false) {
  if (open) {
    const activeId = ROAD_STOPS[currentStopIndex]?.id || 'hero';
    for (const item of mobileNavItems) {
      item.classList.toggle('active', item.dataset.mobileJump === activeId);
    }
    if (!eventConsole.classList.contains('collapsed')) {
      eventConsole.classList.add('collapsed');
      consoleBackdrop.classList.remove('open');
      isSheetOpenState = false;
      updateToggleBtn();
    }
  }
  mobileNavDrawer.classList.toggle('open', open);
  syncBodyScrollLock();

  if (open && !pushedSheetHistory) {
    pushedSheetHistory = true;
    history.pushState({ mobileSheet: 'menu' }, '');
  } else if (!open && pushedSheetHistory && !fromPopState) {
    pushedSheetHistory = false;
    history.back();
  }
}

if (window.innerWidth <= 768) {
  eventConsole.classList.add('collapsed');
}
updateToggleBtn();

window.addEventListener('popstate', () => {
  if (mobileNavDrawer.classList.contains('open')) {
    pushedSheetHistory = false;
    setMenuSheetOpen(false, true);
  } else if (window.innerWidth <= 768 && !eventConsole.classList.contains('collapsed')) {
    pushedSheetHistory = false;
    setEventSheetOpen(false, true);
  }
});

// Swipe gestures for mobile sheets (up on collapsed card -> open, down on sheet -> close)
let cardTouchY = 0;
eventConsole.addEventListener(
  'touchstart',
  (e) => {
    cardTouchY = e.touches[0].clientY;
  },
  { passive: true }
);
eventConsole.addEventListener(
  'touchend',
  (e) => {
    if (window.innerWidth > 768) return;
    const dy = e.changedTouches[0].clientY - cardTouchY;
    if (eventConsole.classList.contains('collapsed') && dy < -32) {
      setEventSheetOpen(true);
    } else if (!eventConsole.classList.contains('collapsed') && dy > 52 && consoleBody.scrollTop <= 2) {
      setEventSheetOpen(false);
    }
  },
  { passive: true }
);

let navTouchY = 0;
mobileNavPanel.addEventListener(
  'touchstart',
  (e) => {
    navTouchY = e.touches[0].clientY;
  },
  { passive: true }
);
mobileNavPanel.addEventListener(
  'touchend',
  (e) => {
    const dy = e.changedTouches[0].clientY - navTouchY;
    const grid = document.getElementById('mobile-nav-grid')!;
    if (dy > 52 && grid.scrollTop <= 2) {
      setMenuSheetOpen(false);
    }
  },
  { passive: true }
);

document.getElementById('console-prev')!.addEventListener('click', goPrevStop);
document.getElementById('console-next')!.addEventListener('click', goNextStop);
consoleToggleBtn.addEventListener('click', () => {
  if (window.innerWidth <= 768) {
    setEventSheetOpen(eventConsole.classList.contains('collapsed'));
  } else {
    eventConsole.classList.toggle('collapsed');
    updateToggleBtn();
  }
});
consoleBackdrop.addEventListener('click', () => setEventSheetOpen(false));
document.getElementById('console-handle')!.addEventListener('click', () => setEventSheetOpen(false));
consoleTitle.addEventListener('click', () => {
  if (window.innerWidth <= 768 && eventConsole.classList.contains('collapsed')) {
    setEventSheetOpen(true);
  }
});
document.getElementById('btn-prev-stop')!.addEventListener('click', goPrevStop);
document.getElementById('btn-next-stop')!.addEventListener('click', goNextStop);

document.getElementById('brand-home')!.addEventListener('click', () => scrollToT(0.015));
document.getElementById('footer-top-btn')!.addEventListener('click', () => scrollToT(0.015));
document.getElementById('footer-reg-btn')!.addEventListener('click', () => openRegisterModal());
document.getElementById('btn-register-top')!.addEventListener('click', () => openRegisterModal());
document.getElementById('btn-hero-register')!.addEventListener('click', () => openRegisterModal());
document.getElementById('btn-hero-explore')!.addEventListener('click', () => scrollToT(0.24));

document.getElementById('btn-mobile-menu')!.addEventListener('click', () => setMenuSheetOpen(true));
document.getElementById('mobile-nav-close')!.addEventListener('click', () => setMenuSheetOpen(false));
mobileNavDrawer.addEventListener('click', (e) => {
  if (e.target === mobileNavDrawer) setMenuSheetOpen(false);
});
document.getElementById('mobile-nav-reg-btn')!.addEventListener('click', () => {
  setMenuSheetOpen(false);
  openRegisterModal();
});
mobileNavItems.forEach((btn) => {
  btn.addEventListener('click', () => {
    const stopId = btn.dataset.mobileJump;
    setMenuSheetOpen(false);
    const stop = ROAD_STOPS.find((s) => s.id === stopId);
    if (stop) {
      scrollToT(stop.t);
    }
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const stop = ROAD_STOPS.find((s) => s.id === btn.dataset.jump);
    if (stop) scrollToT(stop.t);
  });
});

document.querySelectorAll<HTMLButtonElement>('.minimap-stop').forEach((btn) => {
  btn.addEventListener('click', () => {
    scrollToT(parseFloat(btn.dataset.t || '0.02'));
  });
});

// ================= REGISTRATION FORM =================
const regForm = document.getElementById('reg-form') as HTMLFormElement;
const regStatus = document.getElementById('reg-status')!;
const regSubmitBtn = regForm.querySelector('button[type="submit"]') as HTMLButtonElement;

regForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  regStatus.className = 'form-status';

  const selectedMissions = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="reg-missions"]:checked')
  ).map((cb) => cb.value);

  const p1 = (document.getElementById('reg-p1') as HTMLInputElement).value.trim();
  const regNo = (document.getElementById('reg-regno') as HTMLInputElement).value.trim().toUpperCase();
  const year = (document.getElementById('reg-year') as HTMLSelectElement).value;
  const phone = (document.getElementById('reg-phone') as HTMLInputElement).value.replace(/\D/g, '');
  const p2 = hasTeammateCheck.checked
    ? (document.getElementById('reg-p2') as HTMLInputElement).value.trim()
    : '';
  const p2RegNo = hasTeammateCheck.checked
    ? (document.getElementById('reg-p2-regno') as HTMLInputElement).value.trim().toUpperCase()
    : '';

  const expectedPrefix = year === '3' ? 'U05IS24S0' : 'U05IS25S0';
  const regNoValid = new RegExp(`^${expectedPrefix}\\d{3}$`).test(regNo);
  const phoneValid = /^\d{10}$/.test(phone);
  const teammateRegRegex = /^U05IS(24|25)S0\d{3}$/;
  const p2RegValid =
    !hasTeammateCheck.checked || (!p2 && !p2RegNo) || (!!p2 && teammateRegRegex.test(p2RegNo));
  const launchpadNeedsTwo =
    selectedMissions.includes('leonida-launchpad') && (!p2 || !teammateRegRegex.test(p2RegNo));

  const missing: string[] = [];
  if (!p1) missing.push('Name');
  if (!regNo) missing.push('Register No');
  else if (!regNoValid) missing.push(`valid Register No (${expectedPrefix}XXX)`);
  if (!phone) missing.push('Phone No');
  else if (!phoneValid) missing.push('valid 10-digit Phone No');
  if (selectedMissions.length === 0) missing.push('at least one Event');
  if (launchpadNeedsTwo) missing.push(`Teammate Name & Register No (U05IS24S0XXX / U05IS25S0XXX, required for Launchpad)`);
  else if (!p2RegValid) missing.push('valid Teammate Name & Register No (U05IS24S0XXX / U05IS25S0XXX)');

  if (missing.length > 0) {
    regStatus.classList.add('error');
    regStatus.textContent =
      !p1 && !regNo && !phone
        ? 'Please fill in all required fields before submitting.'
        : `Please fill in the missing details: ${missing.join(', ')}.`;
    return;
  }

  regSubmitBtn.disabled = true;
  regSubmitBtn.textContent = 'SUBMITTING...';

  try {
    const baseCode = `TF26-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const rows = selectedMissions.map((eventId, idx) => ({
      registration_code: selectedMissions.length > 1 ? `${baseCode}-${idx + 1}` : baseCode,
      event_id: eventId,
      participant_name: p1,
      register_no: regNo,
      year: parseInt(year, 10),
      phone,
      teammate_name: p2 || null,
      teammate_reg_no: p2RegNo || null,
      agreed_rules: true,
    }));

    const { error } = await supabase.from('registrations').insert(rows);

    if (error) {
      if (error.code === '23505') {
        regStatus.classList.add('duplicate');
        regStatus.textContent = REGISTER_TEXT.duplicate;
      } else {
        regStatus.classList.add('error');
        regStatus.textContent = REGISTER_TEXT.error;
      }
      return;
    }

    regStatus.classList.add('success');
    regStatus.textContent = `${REGISTER_TEXT.successPrefix} ${baseCode}`;
    regForm.reset();
    teammateFields.style.display = 'grid';
  } catch {
    regStatus.classList.add('error');
    regStatus.textContent = REGISTER_TEXT.error;
  } finally {
    regSubmitBtn.disabled = false;
    regSubmitBtn.textContent = REGISTER_TEXT.button;
  }
});
