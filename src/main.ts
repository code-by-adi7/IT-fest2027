import './style.css';
import {
  ABOUT_DATA,
  applyEventOverrides,
  CONTACT_DATA,
  CREW,
  DELETED_EVENTS_STORAGE_KEY,
  EVENTS,
  EVENTS_STORAGE_KEY,
  GENERAL_INSTRUCTIONS,
  HERO_DATA,
  LOADING_TIPS,
  loadLocalEventOverrides,
  REGISTER_TEXT,
  removeDeletedEvents,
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

  <!-- Top HUD -->
  <header class="top-hud">
    <div class="brand-pill" id="brand-home">
      <div>
        <div class="brand-logo">TECHFIESTA 26-27</div>
        <div class="brand-sub">Shree Devi College of Info Science</div>
      </div>
    </div>

    <nav class="nav-pills">
      <button class="nav-pill" data-jump="web-designing">MISSIONS</button>
      <button class="nav-pill" data-jump="rules">RULES</button>
      <button class="nav-pill" data-jump="about">CONTACT</button>
      <button class="nav-pill" data-jump="crew">CREW</button>
    </nav>

    <div class="top-right-col">
      <div class="top-right-actions">
        <button class="radio-pill" id="btn-radio" title="Vice FM - Flower In A Hurricane">
          <span class="radio-bars"><span></span><span></span><span></span></span>
          <span id="radio-label">FLOWER IN A HURRICANE</span>
        </button>
        <button class="mobile-menu-btn" id="btn-mobile-menu" aria-label="Open Menu">☰ MENU</button>
        <button class="hud-cta" id="btn-register-top">REGISTER</button>
      </div>
      <div class="wanted-hud" id="wanted-hud" aria-label="Drive Progress and Missions Visited">
        <div class="wanted-stars" id="wanted-stars">
          ${[0, 1, 2, 3, 4]
            .map(
              (i) => `<svg class="wanted-star" data-star="${i}" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26"/></svg>`
            )
            .join('')}
        </div>
        <span class="missions-counter" id="missions-counter">MISSIONS 0/${EVENTS.length}</span>
      </div>
    </div>
  </header>

  <!-- Mobile Translucent In-World Navigation Menu -->
  <div class="mobile-nav-drawer" id="mobile-nav-drawer">
    <div class="mobile-nav-panel">
      <div class="mobile-nav-header">
        <span class="mobile-nav-kicker">LEONIDA GPS • MENU</span>
        <button class="mobile-nav-close" id="mobile-nav-close" aria-label="Close Menu">✕</button>
      </div>
      <div class="mobile-nav-section-title">MISSIONS &amp; EVENTS</div>
      <div class="mobile-nav-grid">
        ${EVENTS.map(
  (ev) => `
          <button class="mobile-nav-item" data-mobile-jump="${ev.id}">
            <span class="mobile-nav-name">${ev.name}</span>
            <span class="mobile-nav-sub">${ev.tagline}</span>
          </button>`
).join('')}
      </div>
      <div class="mobile-nav-section-title">GUIDELINES &amp; CREW</div>
      <div class="mobile-nav-row">
        <button class="mobile-nav-chip" data-mobile-jump="rules">RULES</button>
        <button class="mobile-nav-chip" data-mobile-jump="about">CONTACT</button>
        <button class="mobile-nav-chip" data-mobile-jump="crew">CREW</button>
        <button class="mobile-nav-chip" data-mobile-jump="hero">START</button>
      </div>
      <button class="btn-primary mobile-nav-reg" id="mobile-nav-reg-btn">REGISTER NOW</button>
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

  <!-- New Mission Slide-In Banner -->
  <div class="mission-banner" id="mission-banner" aria-hidden="true">
    <div class="mission-banner-kicker">NEW MISSION</div>
    <div class="mission-banner-name" id="mission-banner-name">WEB DESIGNING</div>
  </div>

  <!-- Smooth Floating Interactive Event Console (Mission Briefing) -->
  <aside class="event-console side-left" id="event-console">
    <div class="console-top">
      <span class="console-kicker" id="console-kicker">MISSION BRIEFING • LEFT SIDE</span>
      <div class="console-nav">
        <button class="console-arrow" id="console-prev" title="Previous Stop">◀</button>
        <button class="console-arrow" id="console-next" title="Next Stop">▶</button>
        <button class="console-arrow" id="console-toggle" title="Collapse / Expand">▾</button>
      </div>
    </div>
    <h2 class="console-title" id="console-title">WEB DESIGNING</h2>
    <p class="console-tagline" id="console-tagline">Fix it. Build it. Present it.</p>
    <div class="console-tabs" id="console-tabs"></div>
    <div class="console-body" id="console-body"></div>
    <div class="console-footer" id="console-footer">
      <button class="btn-primary" id="console-reg-btn" style="flex:1; padding:0.55rem 1rem; font-size:1.05rem;">ACCEPT MISSION • REGISTER</button>
    </div>
  </aside>

  <!-- Bottom HUD -->
  <div class="bottom-hud" id="bottom-hud">
    <div class="radar-wrap" id="radar-wrap">
      <div class="radar-stoplist" id="radar-stoplist">
        <div class="minimap-header">
          <span>LEONIDA RADAR</span>
          <span id="gps-pct">0%</span>
        </div>
        <div class="minimap-track" id="radar-track">
          ${ROAD_STOPS.map(
  (s) => `
            <button class="minimap-stop" data-stop-id="${s.id}" data-t="${s.t}">
              <span class="blip"></span>
              <span>${s.label}</span>
            </button>`
).join('')}
        </div>
      </div>
      <button class="radar-btn" id="radar-btn" type="button" title="Toggle Mission Stops" aria-expanded="false">
        <svg class="radar-svg" viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <radialGradient id="radarBg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#11192c" />
              <stop offset="100%" stop-color="#060911" />
            </radialGradient>
          </defs>
          <circle cx="60" cy="60" r="58" fill="url(#radarBg)" />
          <!-- Radar Grid Rings & Crosshairs -->
          <circle cx="60" cy="60" r="42" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="1" />
          <circle cx="60" cy="60" r="24" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="1" />
          <line x1="60" y1="4" x2="60" y2="116" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
          <line x1="4" y1="60" x2="116" y2="60" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
          <!-- Dark District Blocks -->
          <rect x="20" y="24" width="22" height="16" rx="2" fill="rgba(255,255,255,0.05)" />
          <rect x="18" y="50" width="20" height="22" rx="2" fill="rgba(255,255,255,0.05)" />
          <rect x="76" y="26" width="22" height="18" rx="2" fill="rgba(255,255,255,0.05)" />
          <rect x="78" y="56" width="20" height="24" rx="2" fill="rgba(255,255,255,0.05)" />
          <!-- Winding Highway -->
          <path d="M 60 108 C 72 86, 46 68, 68 48 C 82 34, 50 20, 60 10" fill="none" stroke="#263147" stroke-width="7" stroke-linecap="round" />
          <path d="M 60 108 C 72 86, 46 68, 68 48 C 82 34, 50 20, 60 10" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1" stroke-dasharray="3 3" />
          <!-- Event Blips -->
          <g id="radar-blips"></g>
          <!-- Player Directional Arrow -->
          <g id="radar-player-arrow" transform="translate(60, 106)">
            <polygon points="0,-6 4.5,4.5 0,2.2 -4.5,4.5" fill="#00f0ff" stroke="#ffffff" stroke-width="1" />
          </g>
        </svg>
        <span class="radar-north">N</span>
      </button>
    </div>

    <div class="mobile-drive-controls">
      <button class="drive-btn" id="btn-steer-left">◀</button>
      <button class="drive-btn" id="btn-prev-stop">PREV</button>
      <button class="drive-btn" id="btn-next-stop">NEXT</button>
      <button class="drive-btn" id="btn-steer-right">▶</button>
    </div>

    <div class="bottom-right-hud">
      <button class="cam-toggle-btn" id="btn-cam-toggle" title="Switch 1st / 3rd Person View">CAM • 3RD</button>
      <div class="speedo-box" id="speedo-box">
        <div class="speed-val" id="speed-val">00</div>
        <div class="speed-unit">MPH • <span id="gear-val">PARK</span></div>
        <div class="zone-label" id="zone-label">START / HERO</div>
      </div>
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
            <span id="teammate-label" style="font-family:var(--font-mono); font-size:0.76rem; letter-spacing:0.1em;">ADD TEAMMATE (REQUIRED FOR LAUNCHPAD / GAMING)</span>
          </label>
          <div class="form-row" id="teammate-fields">
            <div class="form-field">
              <label for="reg-p2">TEAMMATE 1 NAME (PLAYER 2)</label>
              <input id="reg-p2" type="text" placeholder="Player 2 full name" />
            </div>
            <div class="form-field">
              <label for="reg-p2-regno">TEAMMATE 1 REGISTER NO</label>
              <input id="reg-p2-regno" type="text" placeholder="e.g. U05IS25S002" />
            </div>
          </div>
          <div id="bgmi-extra-fields" style="display:none; margin-top:0.65rem;">
            <div class="form-row">
              <div class="form-field">
                <label for="reg-p3">PLAYER 3 NAME (BGMI)</label>
                <input id="reg-p3" type="text" placeholder="Player 3 full name" />
              </div>
              <div class="form-field">
                <label for="reg-p3-regno">PLAYER 3 REGISTER NO</label>
                <input id="reg-p3-regno" type="text" placeholder="e.g. U05IS25S003" />
              </div>
            </div>
            <div class="form-row" style="margin-top:0.65rem;">
              <div class="form-field">
                <label for="reg-p4">PLAYER 4 NAME (BGMI)</label>
                <input id="reg-p4" type="text" placeholder="Player 4 full name" />
              </div>
              <div class="form-field">
                <label for="reg-p4-regno">PLAYER 4 REGISTER NO</label>
                <input id="reg-p4-regno" type="text" placeholder="e.g. U05IS25S004" />
              </div>
            </div>
          </div>
        </div>

        <div class="form-field">
          <label>SELECT MISSIONS (CHECK ALL THAT APPLY)</label>
          <div class="missions-checklist">
            <div class="missions-phase-header">PHASE 1: LEONIDA EVENTS</div>
            ${EVENTS.flatMap((ev, idx) =>
  ev.id === 'gaming'
    ? [
        `<label class="mission-check-item"><input type="checkbox" name="reg-missions" value="gaming-bgmi" /><span>Gaming: BGMI (4 Players)</span></label>`,
        `<label class="mission-check-item"><input type="checkbox" name="reg-missions" value="gaming-efootball" /><span>Gaming: E-Football (2 Players)</span></label>`,
      ]
    : [
        `<label class="mission-check-item"><input type="checkbox" name="reg-missions" value="${ev.id}" ${idx === 0 ? 'checked' : ''} /><span>${ev.name}</span></label>`,
      ]
).join('')}
          </div>
        </div>

        <div class="form-status" id="reg-status"></div>

        <button type="submit" class="btn-angled-submit">${REGISTER_TEXT.button}</button>
      </form>
    </div>
  </div>

  <!-- Full-Screen Mission Passed Overlay -->
  <div class="mission-passed-overlay" id="mission-passed-overlay" aria-hidden="true">
    <div class="mission-passed-card">
      <div class="mission-passed-title">MISSION PASSED</div>
      <div class="mission-passed-sub">REGISTRATION CONFIRMED</div>
      <div class="mission-passed-code" id="mission-passed-code">TF26-000000</div>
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

let worldReady = false;
const statusText = document.getElementById('loading-status-text')!;

const setLoadProgress = (pct: number) => {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  loadingBar.style.width = `${clamped}%`;
  loadingPct.textContent = `${clamped}%`;
};

const finishLoading = () => {
  if (worldReady) return;
  worldReady = true;
  setLoadProgress(100);
  statusText.textContent = 'READY TO LAUNCH';
  enterWrap.style.display = 'block';
};

// 30s safety fallback so ultra-slow networks never stall forever
setTimeout(() => {
  finishLoading();
}, 30000);

btnEnterLeonida.addEventListener('click', () => {
  clearInterval(tipTimer);
  audioUnlocked = true;
  radio.playEngineStart();
  // Call start() synchronously in click handler so mobile browsers allow autoplay!
  radio.start(850);
  window.scrollTo(0, 0);
  world.setScrollProgress(0);
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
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
const radarWrap = document.getElementById('radar-wrap')!;
const radarBtn = document.getElementById('radar-btn')!;
const radarStoplist = document.getElementById('radar-stoplist')!;
const radarTrack = document.getElementById('radar-track')!;
const radarBlips = document.getElementById('radar-blips')!;
const radarPlayerArrow = document.getElementById('radar-player-arrow');
const wantedStarEls = Array.from(document.querySelectorAll<SVGElement>('#wanted-stars .wanted-star'));
const missionsCounter = document.getElementById('missions-counter')!;
const missionBanner = document.getElementById('mission-banner')!;
const missionBannerName = document.getElementById('mission-banner-name')!;
const missionPassedOverlay = document.getElementById('mission-passed-overlay')!;
const missionPassedCode = document.getElementById('mission-passed-code')!;
const regModal = document.getElementById('register-modal')!;
const endFooter = document.getElementById('end-footer')!;
const hasTeammateCheck = document.getElementById('reg-has-teammate') as HTMLInputElement;
const teammateFields = document.getElementById('teammate-fields')!;
const teammateLabel = document.getElementById('teammate-label')!;
const bgmiExtraFields = document.getElementById('bgmi-extra-fields')!;
const regYearSelect = document.getElementById('reg-year') as HTMLSelectElement;
const regNoInput = document.getElementById('reg-regno') as HTMLInputElement;

const syncTeammateFields = () => {
  const selected = new Set(
    Array.from(document.querySelectorAll<HTMLInputElement>('input[name="reg-missions"]:checked')).map((el) => el.value)
  );
  const needsBgmi = selected.has('gaming-bgmi');
  const needsDuo = selected.has('gaming-efootball') || selected.has('leonida-launchpad');
  if (needsBgmi || needsDuo) {
    hasTeammateCheck.checked = true;
  }
  teammateFields.style.display = hasTeammateCheck.checked ? 'grid' : 'none';
  bgmiExtraFields.style.display = needsBgmi ? 'block' : 'none';
  if (needsBgmi) {
    teammateLabel.textContent = 'SQUAD TEAMMATES (3 TEAMMATES REQUIRED FOR BGMI • 4 PLAYERS)';
  } else if (needsDuo) {
    teammateLabel.textContent = 'TEAMMATE (REQUIRED FOR E-FOOTBALL / LAUNCHPAD)';
  } else {
    teammateLabel.textContent = 'ADD TEAMMATE (OPTIONAL)';
  }
};

const visitedEvents = new Set<string>();
const announcedEvents = new Set<string>();
let missionBannerTimer: number | undefined;
let missionPassedTimer: number | undefined;

function getRadarRoadPoint(t: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    x: 60 + Math.sin(clamped * Math.PI * 3.2) * 10,
    y: 106 - clamped * 94,
  };
}

function renderRadarBlips() {
  radarBlips.innerHTML = EVENTS.map((ev) => {
    const pt = getRadarRoadPoint(ev.tPos);
    const offsetX = ev.side === 'left' ? -7 : 7;
    return `<circle cx="${(pt.x + offsetX).toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.4" fill="${ev.accentColor}" stroke="#060911" stroke-width="1" />`;
  }).join('');
}

function updateMissionsCounter() {
  missionsCounter.textContent = `MISSIONS ${visitedEvents.size}/${EVENTS.length}`;
}

function showNewMissionBanner(eventName: string) {
  missionBannerName.textContent = eventName;
  missionBanner.classList.add('visible');
  if (missionBannerTimer) window.clearTimeout(missionBannerTimer);
  missionBannerTimer = window.setTimeout(() => {
    missionBanner.classList.remove('visible');
  }, 1500);
}

function showMissionPassed(code: string) {
  missionPassedCode.textContent = code;
  missionPassedOverlay.classList.add('visible');
  if (missionPassedTimer) window.clearTimeout(missionPassedTimer);
  missionPassedTimer = window.setTimeout(() => {
    missionPassedOverlay.classList.remove('visible');
  }, 2500);
}

function bindRadarStopClicks() {
  radarTrack.querySelectorAll<HTMLButtonElement>('.minimap-stop').forEach((btn) => {
    btn.addEventListener('click', () => {
      scrollToT(parseFloat(btn.dataset.t || '0.02'));
      radarStoplist.classList.remove('open');
      radarBtn.setAttribute('aria-expanded', 'false');
    });
  });
}

renderRadarBlips();
updateMissionsCounter();
bindRadarStopClicks();

radarBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = radarStoplist.classList.toggle('open');
  radarBtn.setAttribute('aria-expanded', String(isOpen));
});

document.addEventListener('click', (e) => {
  if (!radarWrap.contains(e.target as Node)) {
    radarStoplist.classList.remove('open');
    radarBtn.setAttribute('aria-expanded', 'false');
  }
});

const updateRegNoPlaceholder = () => {
  const prefix = regYearSelect.value === '3' ? 'U05IS24S0' : 'U05IS25S0';
  regNoInput.placeholder = `e.g. ${prefix}001`;
};
regYearSelect.addEventListener('change', updateRegNoPlaceholder);
updateRegNoPlaceholder();

hasTeammateCheck.addEventListener('change', syncTeammateFields);
document.querySelector('.missions-checklist')?.addEventListener('change', syncTeammateFields);
syncTeammateFields();

let currentStopIndex = 0;
let activeConsoleStopId: string | null = null;
let prevMph = 0;
let lastHeroT = -1;

// Let the loading screen paint before the heavy 3D setup starts
await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));

const world = new LeonidaWorld(canvas, {
  onLoadProgress: (pct) => {
    if (!worldReady) setLoadProgress(pct);
  },
  onWorldReady: () => {
    finishLoading();
  },
  onSpeedChange: (mph, dir) => {
    speedVal.textContent = String(mph).padStart(2, '0');
    gearVal.textContent = dir;
    radio.updateEngine(mph, mph < prevMph - 1);
    prevMph = mph;
  },
  onCollision: () => {
    radio.playCollisionThud();
    speedoBox.classList.add('impact');
    setTimeout(() => speedoBox.classList.remove('impact'), 260);
  },
  onPassCar: () => {
    radio.playPassWhoosh();
  },
  onStopChange: (stop, progress) => {
    gpsPct.textContent = `${Math.round(progress * 100)}%`;

    // Update live player arrow on round radar
    if (radarPlayerArrow) {
      const pt = getRadarRoadPoint(progress);
      const nextPt = getRadarRoadPoint(Math.min(1, progress + 0.02));
      const angleDeg = (Math.atan2(nextPt.x - pt.x, -(nextPt.y - pt.y)) * 180) / Math.PI;
      radarPlayerArrow.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})`);
    }

    // Light up wanted stars as user drives further
    wantedStarEls.forEach((star, i) => {
      star.classList.toggle('lit', progress >= (i + 1) * 0.18);
    });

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

    if (progress >= 0.945) {
      endFooter.classList.add('visible');
      eventConsole.classList.remove('visible');
    } else {
      endFooter.classList.remove('visible');
    }

    if (stop) {
      const idx = ROAD_STOPS.findIndex((s) => s.id === stop.id);
      if (idx !== -1) currentStopIndex = idx;
    }
    zoneLabel.textContent = stop ? stop.label : 'LEONIDA HIGHWAY';

    document.querySelectorAll<HTMLButtonElement>('.minimap-stop').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.stopId === stop?.id);
    });

    if (!stop || stop.id === 'hero') {
      activeConsoleStopId = null;
      eventConsole.classList.remove('visible');
      return;
    }

    if (stop.id !== activeConsoleStopId) {
      activeConsoleStopId = stop.id;
      const reachedEvent = EVENTS.find((e) => e.id === stop.id);
      if (reachedEvent) {
        visitedEvents.add(reachedEvent.id);
        updateMissionsCounter();
        if (!announcedEvents.has(reachedEvent.id)) {
          announcedEvents.add(reachedEvent.id);
          showNewMissionBanner(reachedEvent.name);
        }
      }
      renderEventConsole(stop);
    }
  },
  onSelectStop: (stopId) => {
    const stop = ROAD_STOPS.find((s) => s.id === stopId);
    if (stop) {
      scrollToT(stop.t);
      if (window.innerWidth <= 768) {
        eventConsole.classList.remove('collapsed');
        updateToggleBtn();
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
    if (regModal.classList.contains('open')) return;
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
  updateToggleBtn();

  const sideText = stop.side === 'left' ? 'LEFT SIDE' : stop.side === 'right' ? 'RIGHT SIDE' : 'FINAL STOP';
  const ev = EVENTS.find((e) => e.id === stop.id);

  if (ev) {
    consoleKicker.textContent = `MISSION BRIEFING • ${sideText}`;
    consoleTitle.textContent = ev.name;
    consoleTagline.textContent = ev.tagline;
    consoleRegBtn.style.display = 'block';
    consoleRegBtn.textContent = 'ACCEPT MISSION • REGISTER';
    consoleRegBtn.onclick = () => openRegisterModal(ev.id);

    const vt = ev.visibleTabs ?? {};
    const tabs: ConsoleTab[] = [];

    if (vt.overview !== false) {
      const gamingBreakdown =
        ev.id === 'gaming'
          ? `
          <div style="display:grid;gap:0.45rem;margin-top:0.6rem;">
            <div style="padding:0.5rem 0.65rem;border-radius:8px;background:rgba(0,240,255,0.08);border-left:3px solid var(--cyan);">
              <strong style="color:var(--cyan);font-size:0.8rem;">GAME 1: BGMI</strong>
              <div style="font-size:0.78rem;color:#dcd4ee;margin-top:0.15rem;">4 Players / Team (1 team/class) • Mobile only • 3 matches (Erangel, Rondo, Miramar) • 65–75% attendance.</div>
            </div>
            <div style="padding:0.5rem 0.65rem;border-radius:8px;background:rgba(255,46,147,0.08);border-left:3px solid var(--pink);">
              <strong style="color:var(--pink);font-size:0.8rem;">GAME 2: E-FOOTBALL</strong>
              <div style="font-size:0.78rem;color:#dcd4ee;margin-top:0.15rem;">2 Players / Team (2 teams/class) • Mobile only • 1v1 or 2v2 (6–10m/half) • 2-group knockout • 65–75% attendance.</div>
            </div>
          </div>`
          : '';
      tabs.push({
        label: 'OVERVIEW',
        html: `
          <p>${ev.description}</p>
          ${gamingBreakdown}
          <div class="console-meta">
            <span class="meta-chip">Team: ${ev.teamSize}</span>
            ${ev.duration ? `<span class="meta-chip">Duration: ${ev.duration}</span>` : ''}
          </div>
        `,
      });
    }

    if (vt.rounds !== false) {
      const roundsHtml = ev.rounds?.length
        ? ev.rounds
            .map(
              (r) =>
                `<div style="margin-bottom:0.55rem;"><strong>${r.title}</strong>${
                  r.duration ? ` <span style="color:var(--muted);font-size:0.78rem;">(${r.duration})</span>` : ''
                }${r.format ? `<div style="font-size:0.82rem;color:var(--muted);">${r.format}</div>` : ''}${
                  r.task ? `<div style="font-size:0.84rem;margin-top:0.15rem;">${r.task}</div>` : ''
                }</div>`
            )
            .join('')
        : ev.missions?.length
          ? ev.missions
              .map(
                (m) =>
                  `<div style="margin-bottom:0.55rem;"><strong>${m.title}</strong><div style="font-size:0.84rem;margin-top:0.15rem;">${m.description}</div></div>`
              )
              .join('')
          : `<p>${ev.description}</p>`;
      tabs.push({ label: ev.id === 'gaming' ? 'GAMES' : 'ROUNDS', html: roundsHtml });
    }

    if (vt.rules !== false) {
      const ruleItems = [...(ev.rules ?? []), ...(ev.importantInstructions ?? []), ...(ev.beforeYouArrive ?? [])];
      let rulesHtml: string;
      if (ev.id === 'gaming' && ruleItems.some((r) => r.startsWith('[BGMI]') || r.startsWith('[E-FOOTBALL]'))) {
        const bgmiRules = ruleItems.filter((r) => r.startsWith('[BGMI]')).map((r) => r.replace(/^\[BGMI\]\s*/, ''));
        const efbRules = ruleItems.filter((r) => r.startsWith('[E-FOOTBALL]')).map((r) => r.replace(/^\[E-FOOTBALL\]\s*/, ''));
        const otherRules = ruleItems.filter((r) => !r.startsWith('[BGMI]') && !r.startsWith('[E-FOOTBALL]'));
        rulesHtml = `
          ${bgmiRules.length ? `<div style="margin-bottom:0.6rem;"><strong style="color:var(--cyan);font-size:0.78rem;letter-spacing:0.06em;">BGMI RULES</strong><ol style="margin-top:0.25rem;">${bgmiRules.map((r) => `<li>${r}</li>`).join('')}</ol></div>` : ''}
          ${efbRules.length ? `<div style="margin-bottom:0.6rem;"><strong style="color:var(--pink);font-size:0.78rem;letter-spacing:0.06em;">E-FOOTBALL RULES</strong><ol style="margin-top:0.25rem;">${efbRules.map((r) => `<li>${r}</li>`).join('')}</ol></div>` : ''}
          ${otherRules.length ? `<div><strong style="color:var(--gold);font-size:0.78rem;letter-spacing:0.06em;">GENERAL / ELIGIBILITY</strong><ul style="margin-top:0.25rem;">${otherRules.map((r) => `<li>${r}</li>`).join('')}</ul></div>` : ''}
        `;
      } else {
        rulesHtml = ruleItems.length
          ? `<ol>${ruleItems.map((r) => `<li>${r}</li>`).join('')}</ol>`
          : `<p>Standard Techfiesta rules apply. Carry a valid college ID card.</p>`;
      }
      tabs.push({
        label: 'RULES',
        html: rulesHtml,
      });
    }

    if (vt.contact !== false) {
      const fac = ev.facultyCoordinators?.length
        ? ev.facultyCoordinators
        : [{ name: '[Faculty Coordinator]', phone: '[Phone]' }];
      const stu = ev.studentCoordinators?.length
        ? ev.studentCoordinators
        : [{ name: '[Student Coordinator]', phone: '[Phone]' }];
      tabs.push({
        label: 'CONTACT',
        html: `
          <div style="margin-bottom:0.55rem;">
            <strong style="color:var(--cyan);font-size:0.78rem;letter-spacing:0.06em;">FACULTY COORDINATORS</strong>
            <ul style="margin-top:0.25rem;">${fac.map((c) => `<li>${c.name} — ${c.phone}</li>`).join('')}</ul>
          </div>
          <div>
            <strong style="color:var(--pink);font-size:0.78rem;letter-spacing:0.06em;">STUDENT COORDINATORS</strong>
            <ul style="margin-top:0.25rem;">${stu.map((c) => `<li>${c.name} — ${c.phone}</li>`).join('')}</ul>
          </div>
        `,
      });
    }

    if (tabs.length === 0) {
      tabs.push({ label: 'OVERVIEW', html: `<p>${ev.description}</p>` });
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
    setConsoleTabs([
      { label: 'JOIN', html: `<p>${REGISTER_TEXT.subtext}</p>` },
    ]);
  }

  eventConsole.classList.add('visible');
}

function openRegisterModal(preselectEventId?: string) {
  if (preselectEventId) {
    const targetVal = preselectEventId === 'gaming' ? 'gaming-bgmi' : preselectEventId;
    document.querySelectorAll<HTMLInputElement>('input[name="reg-missions"]').forEach((cb) => {
      cb.checked = cb.value === targetVal;
    });
  }
  syncTeammateFields();
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  radio.setEngineMuted(true);
  regModal.classList.add('open');
}

function closeRegisterModal() {
  regModal.classList.remove('open');
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  radio.setEngineMuted(false);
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
function updateToggleBtn() {
  const isCollapsed = eventConsole.classList.contains('collapsed');
  if (window.innerWidth <= 768) {
    consoleToggleBtn.textContent = isCollapsed ? 'DETAILS ▴' : '✕';
  } else {
    consoleToggleBtn.textContent = isCollapsed ? '▸' : '▾';
  }
}
updateToggleBtn();

document.getElementById('console-prev')!.addEventListener('click', goPrevStop);
document.getElementById('console-next')!.addEventListener('click', goNextStop);
consoleToggleBtn.addEventListener('click', () => {
  eventConsole.classList.toggle('collapsed');
  updateToggleBtn();
});
consoleTitle.addEventListener('click', () => {
  if (window.innerWidth <= 768) {
    eventConsole.classList.toggle('collapsed');
    updateToggleBtn();
  }
});
document.getElementById('btn-prev-stop')!.addEventListener('click', goPrevStop);
document.getElementById('btn-next-stop')!.addEventListener('click', goNextStop);

const btnCamToggle = document.getElementById('btn-cam-toggle')!;
btnCamToggle.addEventListener('click', () => {
  const isFp = world.toggleCameraView();
  btnCamToggle.textContent = isFp ? 'CAM • 1ST' : 'CAM • 3RD';
  btnCamToggle.classList.toggle('active', isFp);
});

document.getElementById('brand-home')!.addEventListener('click', () => scrollToT(0.015));
document.getElementById('footer-top-btn')!.addEventListener('click', () => scrollToT(0.015));
document.getElementById('footer-reg-btn')!.addEventListener('click', () => openRegisterModal());
document.getElementById('btn-register-top')!.addEventListener('click', () => openRegisterModal());
document.getElementById('btn-hero-register')!.addEventListener('click', () => openRegisterModal());
document.getElementById('btn-hero-explore')!.addEventListener('click', () => scrollToT(0.24));

const mobileNavDrawer = document.getElementById('mobile-nav-drawer')!;
const closeMobileNav = () => mobileNavDrawer.classList.remove('open');

document.getElementById('btn-mobile-menu')!.addEventListener('click', () => {
  mobileNavDrawer.classList.add('open');
});
document.getElementById('mobile-nav-close')!.addEventListener('click', closeMobileNav);
mobileNavDrawer.addEventListener('click', (e) => {
  if (e.target === mobileNavDrawer) closeMobileNav();
});
document.getElementById('mobile-nav-reg-btn')!.addEventListener('click', () => {
  closeMobileNav();
  openRegisterModal();
});
document.querySelectorAll<HTMLButtonElement>('[data-mobile-jump]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const stopId = btn.dataset.mobileJump;
    closeMobileNav();
    const stop = ROAD_STOPS.find((s) => s.id === stopId);
    if (stop) {
      scrollToT(stop.t);
      if (stop.id !== 'hero') {
        eventConsole.classList.remove('collapsed');
        updateToggleBtn();
      }
    }
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const stop = ROAD_STOPS.find((s) => s.id === btn.dataset.jump);
    if (stop) scrollToT(stop.t);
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
  const hasBgmi = selectedMissions.includes('gaming-bgmi');
  const hasEfootball = selectedMissions.includes('gaming-efootball');
  const p3 = hasBgmi ? (document.getElementById('reg-p3') as HTMLInputElement).value.trim() : '';
  const p3RegNo = hasBgmi ? (document.getElementById('reg-p3-regno') as HTMLInputElement).value.trim().toUpperCase() : '';
  const p4 = hasBgmi ? (document.getElementById('reg-p4') as HTMLInputElement).value.trim() : '';
  const p4RegNo = hasBgmi ? (document.getElementById('reg-p4-regno') as HTMLInputElement).value.trim().toUpperCase() : '';

  const expectedPrefix = year === '3' ? 'U05IS24S0' : 'U05IS25S0';
  const regNoValid = new RegExp(`^${expectedPrefix}\\d{3}$`).test(regNo);
  const phoneValid = /^\d{10}$/.test(phone);
  const teammateRegRegex = /^U05IS(24|25)S0\d{3}$/;
  const p2RegValid =
    !hasTeammateCheck.checked || (!p2 && !p2RegNo) || (!!p2 && teammateRegRegex.test(p2RegNo));
  const duoNeedsTwo =
    (selectedMissions.includes('leonida-launchpad') || hasEfootball || hasBgmi) &&
    (!p2 || !teammateRegRegex.test(p2RegNo));
  const bgmiNeedsFour =
    hasBgmi && (!p3 || !teammateRegRegex.test(p3RegNo) || !p4 || !teammateRegRegex.test(p4RegNo));

  const missing: string[] = [];
  if (!p1) missing.push('Name');
  if (!regNo) missing.push('Register No');
  else if (!regNoValid) missing.push(`valid Register No (${expectedPrefix}XXX)`);
  if (!phone) missing.push('Phone No');
  else if (!phoneValid) missing.push('valid 10-digit Phone No');
  if (selectedMissions.length === 0) missing.push('at least one Event');
  if (duoNeedsTwo) missing.push('Player 2 Name & Register No (U05IS24S0XXX / U05IS25S0XXX)');
  else if (!p2RegValid) missing.push('valid Teammate Name & Register No (U05IS24S0XXX / U05IS25S0XXX)');
  if (bgmiNeedsFour) missing.push('Player 3 & Player 4 Name and Register No (required for BGMI)');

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
    const rows = selectedMissions.map((missionVal, idx) => {
      const isBgmi = missionVal === 'gaming-bgmi';
      const isEfb = missionVal === 'gaming-efootball';
      const eventId = isBgmi || isEfb ? 'gaming' : missionVal;
      const gameTag = isBgmi ? '-BGMI' : isEfb ? '-EFB' : '';
      const code = selectedMissions.length > 1 ? `${baseCode}${gameTag}-${idx + 1}` : `${baseCode}${gameTag}`;
      const teammateNames = isBgmi ? [p2, p3, p4].filter(Boolean).join(', ') : p2 || null;
      const teammateRegs = isBgmi ? [p2RegNo, p3RegNo, p4RegNo].filter(Boolean).join(', ') : p2RegNo || null;
      return {
        registration_code: code,
        event_id: eventId,
        participant_name: p1,
        register_no: regNo,
        year: parseInt(year, 10),
        phone,
        teammate_name: teammateNames,
        teammate_reg_no: teammateRegs,
        agreed_rules: true,
      };
    });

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
    syncTeammateFields();
    showMissionPassed(baseCode);
  } catch {
    regStatus.classList.add('error');
    regStatus.textContent = REGISTER_TEXT.error;
  } finally {
    regSubmitBtn.disabled = false;
    regSubmitBtn.textContent = REGISTER_TEXT.button;
  }
});

// ================= LIVE ADMIN EVENT SYNC =================
function refreshDynamicEventUI() {
  const mobileGrid = document.querySelector('.mobile-nav-grid');
  if (mobileGrid) {
    mobileGrid.innerHTML = EVENTS.map(
      (ev) => `
      <button class="mobile-nav-item" data-mobile-jump="${ev.id}">
        <span class="mobile-nav-name">${ev.name}</span>
        <span class="mobile-nav-sub">${ev.tagline}</span>
      </button>`
    ).join('');
    mobileGrid.querySelectorAll<HTMLButtonElement>('[data-mobile-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stop = ROAD_STOPS.find((s) => s.id === btn.dataset.mobileJump);
        if (stop) scrollToT(stop.t);
        mobileNavDrawer.classList.remove('open');
      });
    });
  }

  const checklist = document.querySelector('.missions-checklist');
  if (checklist) {
    const checked = new Set(
      Array.from(document.querySelectorAll<HTMLInputElement>('input[name="reg-missions"]:checked')).map((el) => el.value)
    );
    checklist.innerHTML = `
      <div class="missions-phase-header">PHASE 1: LEONIDA EVENTS</div>
      ${EVENTS.flatMap((ev, idx) =>
        ev.id === 'gaming'
          ? [
              `<label class="mission-check-item"><input type="checkbox" name="reg-missions" value="gaming-bgmi" ${checked.has('gaming-bgmi') ? 'checked' : ''} /><span>Gaming: BGMI (4 Players)</span></label>`,
              `<label class="mission-check-item"><input type="checkbox" name="reg-missions" value="gaming-efootball" ${checked.has('gaming-efootball') ? 'checked' : ''} /><span>Gaming: E-Football (2 Players)</span></label>`,
            ]
          : [
              `<label class="mission-check-item"><input type="checkbox" name="reg-missions" value="${ev.id}" ${
                checked.size ? (checked.has(ev.id) ? 'checked' : '') : idx === 0 ? 'checked' : ''
              } /><span>${ev.name}</span></label>`,
            ]
      ).join('')}
    `;
    syncTeammateFields();
  }

  renderRadarBlips();
  radarTrack.innerHTML = ROAD_STOPS.map(
    (s) => `
      <button class="minimap-stop" data-stop-id="${s.id}" data-t="${s.t}">
        <span class="blip"></span>
        <span>${s.label}</span>
      </button>`
  ).join('');
  bindRadarStopClicks();
  updateMissionsCounter();

  const activeStop = ROAD_STOPS[currentStopIndex];
  if (activeStop && eventConsole.classList.contains('visible')) {
    renderEventConsole(activeStop);
  }
  world.refreshLandmarks();
}

window.addEventListener('storage', (e) => {
  if (e.key === EVENTS_STORAGE_KEY || e.key === DELETED_EVENTS_STORAGE_KEY) {
    loadLocalEventOverrides();
    refreshDynamicEventUI();
  }
});

(async () => {
  try {
    const { data, error } = await supabase.from('fest_events').select('*');
    if (error || !data || data.length === 0) return;
    const delRow = data.find((r: Record<string, unknown>) => String(r.id) === '__deleted_events__');
    const deletedIds = Array.isArray(delRow?.rules) ? (delRow.rules as string[]) : [];
    const mapped = data
      .filter((r: Record<string, unknown>) => String(r.id) !== '__deleted_events__')
      .map((row: Record<string, unknown>) => {
      const rawMissions = Array.isArray(row.missions) ? (row.missions as { title: string; description: string }[]) : [];
      const coordMeta = rawMissions.find((m) => m?.title === '__coordinators__');
      const tabsMeta = rawMissions.find((m) => m?.title === '__visible_tabs__');
      const cleanMissions = rawMissions.filter(
        (m) => m?.title !== '__coordinators__' && m?.title !== '__visible_tabs__'
      );
      let parsedCoords: { faculty?: { name: string; phone: string }[]; student?: { name: string; phone: string }[] } = {};
      if (coordMeta?.description) {
        try {
          parsedCoords = JSON.parse(coordMeta.description);
        } catch {
          // ignore malformed meta
        }
      }
      let parsedTabs: { overview?: boolean; rounds?: boolean; rules?: boolean; contact?: boolean } | undefined;
      if (tabsMeta?.description) {
        try {
          parsedTabs = JSON.parse(tabsMeta.description);
        } catch {
          // ignore malformed meta
        }
      }
      const fac =
        Array.isArray(row.faculty_coordinators) && row.faculty_coordinators.length
          ? row.faculty_coordinators
          : parsedCoords.faculty;
      const stu =
        Array.isArray(row.student_coordinators) && row.student_coordinators.length
          ? row.student_coordinators
          : parsedCoords.student;

      return {
        id: String(row.id),
        name: String(row.name ?? row.id),
        shortName: String(row.short_name ?? row.name ?? row.id),
        tagline: String(row.tagline ?? ''),
        description: String(row.description ?? ''),
        teamSize: String(row.team_size ?? '[TBA]'),
        ...(row.duration ? { duration: String(row.duration) } : {}),
        side: (row.side === 'right' ? 'right' : 'left') as 'left' | 'right',
        accentColor: String(row.accent_color ?? '#00f0ff'),
        accentHex: Number(row.accent_hex ?? 0x00f0ff),
        tPos: Number(row.t_pos ?? 0.5),
        ...(Array.isArray(row.rounds) && row.rounds.length ? { rounds: row.rounds } : {}),
        ...(cleanMissions.length ? { missions: cleanMissions } : {}),
        ...(Array.isArray(row.rules) && row.rules.length ? { rules: row.rules } : {}),
        ...(Array.isArray(row.important_instructions) && row.important_instructions.length
          ? { importantInstructions: row.important_instructions }
          : {}),
        ...(Array.isArray(row.before_you_arrive) && row.before_you_arrive.length
          ? { beforeYouArrive: row.before_you_arrive }
          : {}),
        ...(Array.isArray(fac) && fac.length ? { facultyCoordinators: fac } : {}),
        ...(Array.isArray(stu) && stu.length ? { studentCoordinators: stu } : {}),
        ...(parsedTabs ? { visibleTabs: parsedTabs } : {}),
      };
    });
    applyEventOverrides(mapped);
    if (deletedIds.length) removeDeletedEvents(deletedIds);
    refreshDynamicEventUI();
  } catch {
    // fest_events table not created yet — silently keep festData.ts + localStorage
  }
})();
