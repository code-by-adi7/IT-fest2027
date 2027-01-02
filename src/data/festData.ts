export interface EventRound {
  title: string;
  duration?: string;
  format?: string;
  task?: string;
  howItWorks?: string;
  scoring?: string[];
  aiUsage?: string;
  judgesQuestions?: string[];
  importantNote?: string;
}

export interface Coordinator {
  name: string;
  phone: string;
}

export interface FestEvent {
  id:
    | 'web-designing'
    | 'leonida-launchpad'
    | 'ctf'
    | 'gaming'
    | 'techwalk'
    | 'surprise-event'
    | 'it-manager'
    | 'escape-room'
    | 'photo-videography';
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  teamSize: string;
  duration?: string;
  side: 'left' | 'right';
  accentColor: string;
  accentHex: number;
  tPos: number; // Position along the 3D road spline (0..1)
  rounds?: EventRound[];
  missions?: { title: string; description: string }[];
  rules?: string[];
  importantInstructions?: string[];
  beforeYouArrive?: string[];
  facultyCoordinators?: Coordinator[];
  studentCoordinators?: Coordinator[];
  visibleTabs?: {
    overview?: boolean;
    rounds?: boolean;
    rules?: boolean;
    contact?: boolean;
  };
}

export const LOADING_TIPS = [
  'Tip: Read the rules before you start the heist.',
  'Tip: Fix the easy bugs first.',
  'Tip: A good pitch is a short pitch.',
  'Tip: Keep your college ID ready.',
  'Tip: Never share your flags.',
];

export const HERO_DATA = {
  title: 'TECHFIESTA 26-27',
  subtitle: 'Welcome to Leonida. Pick your mission. Own the city.',
  presentedBy: 'Presented by Shree Devi College of Information Science',
};

export const ABOUT_DATA = {
  heading: 'Welcome to Leonida',
  body: 'Techfiesta 26-27 is the annual technical fest presented by Shree Devi College of Information Science. It brings students from different colleges together to compete, create and show their skills in web design, product launching and cybersecurity. This year the city of Leonida is the stage. Choose your mission, build your reputation and make your name known.',
};

export const EVENTS: FestEvent[] = [
  {
    id: 'web-designing',
    name: 'Web Designing',
    shortName: 'WEB DESIGN',
    tagline: 'Fix it. Build it. Present it.',
    description:
      'A three-round competition that tests your knowledge, debugging skills and website-building ability. Show how well you understand the web, from finding bugs to building and presenting a complete website.',
    teamSize: '[TBA]',
    side: 'left',
    accentColor: '#00f0ff',
    accentHex: 0x00f0ff,
    tPos: 0.30,
    rounds: [
      {
        title: 'Round 1: Welcome to Leonida (Quiz)',
        duration: '10 minutes',
        format: 'Basic knowledge-based multiple-choice quiz',
        scoring: ['Based on correct answers and the time taken to finish'],
      },
      {
        title: 'Round 2: Wanted Level (Debug the Website)',
        duration: '30 minutes (one overall timer for all sets)',
        task: 'You will get 4 broken websites. Each has 3 files (HTML, CSS and JS) with intentional errors.',
        howItWorks: 'All 4 sets are given together. Solve them in any order and manage your own pace.',
        scoring: [
          'Number of sets fully completed (if not completed, the number of errors found)',
          'Errors identified correctly',
          'Fixes, meaning the website works correctly',
          'Finishing within the time limit',
        ],
      },
      {
        title: 'Round 3: The Final Heist (Build and Present)',
        task: 'Build a complete website from a given requirement document, then present it to the judges.',
        aiUsage:
          'Generative AI is allowed. Agentic AI is allowed only if there is enough time for judges to evaluate each participant separately. This will be announced later.',
        judgesQuestions: [
          'Does your website meet all the given requirements and features?',
          'How does the website work?',
          'Which technologies did you use (HTML, CSS, JavaScript, backend, etc.)?',
          'How do the frontend and backend work together?',
          'Can you explain specific functions or code sections?',
          'How are data and user inputs handled?',
          'Can you make a small live change to the website?',
          'If you used AI, can you explain the generated code?',
        ],
        importantNote: 'You must clearly understand your entire project, including any AI-generated code.',
      },
    ],
  },
  {
    id: 'leonida-launchpad',
    name: 'LEONIDA LAUNCHPAD – The Grand Product Launch',
    shortName: 'LAUNCHPAD',
    tagline: 'Pitch it. Sell it. Win Leonida.',
    description:
      'An inter-collegiate product launch competition that challenges you to show creativity, innovation, entrepreneurial mindset and marketing skills. Introduce your original product, impress the judges and sell your idea to the city.',
    teamSize: 'Exactly 2 participants',
    duration: 'Approximately 4–5 hours, depending on the number of registered teams.',
    side: 'right',
    accentColor: '#ff2e93',
    accentHex: 0xff2e93,
    tPos: 0.48,
    missions: [
      {
        title: 'Mission 1: STREET TAKEOVER',
        description:
          'Introduce your original product, demonstrate how it works, and attract the audience and judges through strong marketing and presentation.',
      },
      {
        title: 'Mission 2: THE SHARK TANK HEIST',
        description:
          'Shortlisted teams face unexpected business challenges. Convince the judges with creative sales strategies, persuasive communication and quick decisions.',
      },
    ],
    rules: [
      'Each team must have exactly 2 participants.',
      'You must present an original product or working prototype.',
      'Bring your own laptop and make sure you have internet connectivity.',
      'Both missions must be completed within the allotted time.',
      'Mobile phone usage, plagiarism and unfair means are strictly prohibited.',
      "Maintain discipline and professionalism. The judges' decision is final and binding.",
    ],
    importantInstructions: [
      'Report to the venue 30 minutes before the event starts.',
      'A valid college ID card is compulsory for all participants.',
      'Both team members must actively take part in the presentation.',
      'Strictly follow the time limit of each mission.',
      'Arrange all product materials, prototypes and presentation files yourselves.',
      'Any rule violation may lead to disqualification.',
    ],
  },
  {
    id: 'ctf',
    name: 'CTF – Capture The Flag',
    shortName: 'CTF CYBER',
    tagline: 'Hack the city. Find the flags.',
    description:
      'A single-round cybersecurity challenge where you solve security puzzles, find hidden flags and score points. PCs are provided by the organisers. Bringing your own laptop is recommended.',
    teamSize: '[TBA]',
    side: 'left',
    accentColor: '#ffb800',
    accentHex: 0xffb800,
    tPos: 0.66,
    rounds: [
      {
        title: 'Single-Round Cybersecurity Challenge',
        format: 'One round, Capture The Flag',
        task: 'Solve the given security challenges, find the hidden flags and submit them to score points.',
      },
    ],
    rules: [
      'PCs will be provided by the organisers. Bringing your own laptop is recommended (and keep it charged).',
      'Attack only the challenges and systems provided by the organisers. Targeting event infrastructure, other participants or any outside system is prohibited.',
      'Do not share flags, answers or hints with other participants.',
      'Plagiarism and unfair means are strictly prohibited and may lead to disqualification.',
      "Maintain discipline and professionalism. The judges' and organisers' decisions are final.",
    ],
    beforeYouArrive: [
      'Report to the venue 30 minutes before the event starts.',
      'Carry a valid college ID card.',
      'If you bring your own laptop, install and test the tools you normally use.',
    ],
  },
  {
    id: 'gaming',
    name: 'Battleverse: Epic Gaming Showdown',
    shortName: 'GAMING',
    tagline: 'BGMI (4 Players) • E-Football (2 Players)',
    description:
      'Battleverse: Epic Gaming Showdown at Shree Devi College of Information Science, Ballalbagh. Compete across two mobile-only titles: BGMI (4-player squad, strictly 1 team per class) and E-Football (2-player team, 2 teams allowed per class).',
    teamSize: 'BGMI: 4 Players | E-Football: 2 Players',
    side: 'right',
    accentColor: '#ff5c7a',
    accentHex: 0xff5c7a,
    tPos: 0.35,
    rounds: [
      {
        title: 'BGMI — Battlegrounds Mobile India',
        format: '4 Players per Team (Strictly 1 Team per Class) • Mobile Only',
        task: '3 matches played per schedule. Maps Erangel, Rondo, and Miramar are compulsory. Scoring is based on individual kills and team rankings.',
      },
      {
        title: 'E-Football',
        format: '2 Players per Team (2 Teams Allowed per Class) • Mobile Only',
        task: '1v1 or 2v2 (6-10 mins/half, normal speed). Two-group knockout format where winners advance. Draw: extra time & penalties.',
      },
    ],
    rules: [
      '[BGMI] Team: 4 players per team (strictly 1 team per class).',
      '[BGMI] Devices: Only mobile phones are allowed.',
      '[BGMI] Fair Play: No hacks or cheating; results in instant disqualification.',
      '[BGMI] Matches: 3 matches will be played based on the provided schedule.',
      '[BGMI] Maps: Players must download Erangel, Rondo, and Miramar (compulsory).',
      '[BGMI] Matchmaking: Join custom rooms on time; otherwise, you must wait until the next round.',
      '[BGMI] Points: Scoring is based on individual kills and team rankings.',
      '[BGMI] Registration Criteria: Players must have at least 65-75% attendance to participate.',
      '[E-FOOTBALL] Team: 2 players per team (2 teams allowed per class).',
      '[E-FOOTBALL] Devices: Only mobile phones are allowed.',
      "[E-FOOTBALL] Fair Play: No cheating; the organizer's decision is final (instant disqualification).",
      '[E-FOOTBALL] Match Format: 1v1 or 2v2; 6-10 minutes per half at normal speed.',
      '[E-FOOTBALL] Structure: Teams will be divided into two groups in a knockout format (winners advance).',
      '[E-FOOTBALL] Draw: Extra time and penalties.',
      "[E-FOOTBALL] Disconnect: Match restart or organizer's decision.",
      '[E-FOOTBALL] Conduct: No quitting or time wasting.',
      '[E-FOOTBALL] Registration Criteria: Players must have 65-75% attendance to participate.',
    ],
  },
  {
    id: 'techwalk',
    name: 'Techwalk',
    shortName: 'TECHWALK',
    tagline: 'Style meets tech on the Leonida runway.',
    description:
      'A creative tech-themed ramp walk where teams blend futuristic fashion, storytelling, and technology into an unforgettable stage showcase.',
    teamSize: '[TBA]',
    side: 'left',
    accentColor: '#00f0ff',
    accentHex: 0x00f0ff,
    tPos: 0.42,
    rounds: [
      {
        title: 'Theme Showcase & Runway Round',
        format: 'Stage walk with theme presentation',
        task: 'Present your tech-inspired concept, costume design, and stage choreography.',
      },
    ],
    rules: [
      'Carry a valid college ID card.',
      'Submit audio/visual cues to the stage desk prior to your slot.',
      "Maintain discipline and professionalism. Judges' decisions are final.",
    ],
  },
  {
    id: 'surprise-event',
    name: 'Surprise Event',
    shortName: 'SURPRISE',
    tagline: 'Expect the unexpected in Leonida.',
    description:
      'A mystery mission revealed only when the clock starts. Test your adaptability, quick thinking, and teamwork under pressure.',
    teamSize: '[TBA]',
    side: 'right',
    accentColor: '#b44cff',
    accentHex: 0xb44cff,
    tPos: 0.49,
    rounds: [
      {
        title: 'Classified Mystery Mission',
        format: 'Revealed live at the venue',
        task: 'Adapt fast and solve the surprise challenge before time runs out.',
      },
    ],
    rules: [
      'Report to the venue 30 minutes before the event starts.',
      'Carry a valid college ID card.',
      'Follow all live instructions given by the event coordinators.',
    ],
  },
  {
    id: 'it-manager',
    name: 'IT Manager',
    shortName: 'IT MANAGER',
    tagline: 'Lead the crew. Own the boardroom.',
    description:
      'Step into the shoes of a tech executive. Face aptitude tests, crisis management, stress interviews, and leadership challenges to claim the top title.',
    teamSize: 'Individual',
    side: 'left',
    accentColor: '#ffb800',
    accentHex: 0xffb800,
    tPos: 0.56,
    rounds: [
      {
        title: 'Round 1: Aptitude & Tech Briefing',
        format: 'Written / MCQ screening',
      },
      {
        title: 'Round 2: Crisis Simulation & Stress Interview',
        format: 'Panel evaluation',
        task: 'Handle real-world IT leadership scenarios and defend your decisions.',
      },
    ],
    rules: [
      'Individual participation only.',
      'Carry a valid college ID card and formal/smart-casual attire if required.',
      "Judges' decisions are final and binding.",
    ],
  },
  {
    id: 'escape-room',
    name: 'Escape Room',
    shortName: 'ESCAPE ROOM',
    tagline: 'Decode the clues. Beat the clock.',
    description:
      'Locked inside a high-stakes Leonida vault. Solve ciphers, logic puzzles, and hidden clues with your squad before the timer hits zero.',
    teamSize: '[TBA]',
    side: 'right',
    accentColor: '#ff2e93',
    accentHex: 0xff2e93,
    tPos: 0.63,
    rounds: [
      {
        title: 'Timed Vault Breakout',
        format: 'Timed puzzle & cipher escape challenge',
        task: 'Uncover every clue and unlock the final exit in the shortest time.',
      },
    ],
    rules: [
      'Do not damage props or force-open locked mechanisms.',
      'Carry a valid college ID card.',
      'No external hints or mobile phones inside the escape room.',
    ],
  },
  {
    id: 'photo-videography',
    name: 'Photo/Videography',
    shortName: 'PHOTO / VIDEO',
    tagline: 'Frame the city. Capture the vibe.',
    description:
      'Capture the energy, neon, and stories of Techfiesta through your lens. Shoot, edit, and deliver a compelling visual reel or photo series.',
    teamSize: '[TBA]',
    side: 'left',
    accentColor: '#38bdf8',
    accentHex: 0x38bdf8,
    tPos: 0.70,
    rounds: [
      {
        title: 'On-Campus Shoot & Edit',
        format: 'Theme-based photography / videography submission',
        task: 'Capture original shots during the fest and submit your final edit before the deadline.',
      },
    ],
    rules: [
      'Bring your own camera/phone and editing setup.',
      'All entries must be original and shot during the event.',
      'Plagiarism or stock footage is strictly prohibited.',
    ],
  },
];

export const CREW = [
  {
    role: 'The Duo',
    desc: 'The faces of Leonida. Ready for anything.',
    tag: 'HOSTS',
    color: '#ff2e93',
  },
  {
    role: 'The Mastermind',
    desc: 'Plans every move. Leads the whole fest.',
    tag: 'LEADERSHIP',
    color: '#b44cff',
  },
  {
    role: 'The Hacker',
    desc: 'Breaks the code. Finds every flag.',
    tag: 'CTF',
    color: '#ffb800',
  },
  {
    role: 'The Designer',
    desc: 'Turns broken pages into beautiful websites.',
    tag: 'WEB DESIGNING',
    color: '#00f0ff',
  },
  {
    role: 'The Pitcher',
    desc: 'Sells any idea to anyone.',
    tag: 'LEONIDA LAUNCHPAD',
    color: '#ff6b35',
  },
];

export const GENERAL_INSTRUCTIONS = [
  'Report to the venue 30 minutes before the event.',
  'Carry a valid college ID card. It is compulsory for all participants.',
  'Both team members must actively take part.',
  'Follow the time limits strictly.',
  'Arrange all required materials, prototypes and files yourselves.',
  'Any rule violation may lead to disqualification.',
  "Judges' decisions are final.",
];

export const REGISTER_TEXT = {
  heading: 'Join the Heist',
  subtext: 'Fill in your details and lock your spot in Leonida. Registration is free.',
  checkbox: 'I have read the rules and agree to follow them.',
  button: 'SUBMIT REGISTRATION',
  successPrefix: 'MISSION PASSED – Your team is registered. See you in Leonida. Your Registration ID:',
  error: 'MISSION FAILED – Something went wrong. Please check your details and try again.',
  duplicate: 'This email or phone number is already registered for this event.',
};

export const CONTACT_DATA = {
  coordinators: [
    'Event coordinator 1: [Name] – [Phone]',
    'Event coordinator 2: [Name] – [Phone]',
  ],
  email: 'Email: [TBA]',
  venue: 'Venue: Shree Devi College of Information Science, [Address – TBA]',
  footer: 'Techfiesta 26-27 | Presented by Shree Devi College of Information Science © 2026 Techfiesta. All rights reserved.',
};

export interface RoadStop {
  id: string;
  label: string;
  t: number;
  side: 'center' | 'left' | 'right';
}

export const ROAD_STOPS: RoadStop[] = [
  { id: 'hero', label: 'START / HERO', t: 0.02, side: 'center' },
  { id: 'about', label: 'ABOUT LEONIDA', t: 0.08, side: 'right' },
  { id: 'web-designing', label: 'WEB DESIGNING', t: 0.14, side: 'left' },
  { id: 'leonida-launchpad', label: 'LAUNCHPAD', t: 0.21, side: 'right' },
  { id: 'ctf', label: 'CTF CYBER', t: 0.28, side: 'left' },
  { id: 'gaming', label: 'GAMING', t: 0.35, side: 'right' },
  { id: 'techwalk', label: 'TECHWALK', t: 0.42, side: 'left' },
  { id: 'surprise-event', label: 'SURPRISE EVENT', t: 0.49, side: 'right' },
  { id: 'it-manager', label: 'IT MANAGER', t: 0.56, side: 'left' },
  { id: 'escape-room', label: 'ESCAPE ROOM', t: 0.63, side: 'right' },
  { id: 'photo-videography', label: 'PHOTO / VIDEO', t: 0.70, side: 'left' },
  { id: 'rules', label: 'INSTRUCTIONS', t: 0.79, side: 'right' },
  { id: 'crew', label: 'MEET THE CREW', t: 0.87, side: 'left' },
  { id: 'register', label: 'JOIN THE HEIST', t: 0.96, side: 'center' },
];

export const EVENTS_STORAGE_KEY = 'techfiesta_admin_events_v1';
export const DELETED_EVENTS_STORAGE_KEY = 'techfiesta_admin_deleted_events_v1';

export function removeDeletedEvents(ids: string[]) {
  if (!ids.length) return;
  const dead = new Set(ids);
  for (let i = EVENTS.length - 1; i >= 0; i--) {
    if (dead.has(EVENTS[i].id)) EVENTS.splice(i, 1);
  }
  for (let i = ROAD_STOPS.length - 1; i >= 0; i--) {
    if (dead.has(ROAD_STOPS[i].id)) ROAD_STOPS.splice(i, 1);
  }
}

export function applyEventOverrides(overrides: Array<Omit<Partial<FestEvent>, 'id'> & { id: string }>) {
  for (const ov of overrides) {
    if (!ov || !ov.id) continue;
    const existing = EVENTS.find((e) => e.id === ov.id);
    if (existing) {
      Object.assign(existing, ov);
      const stop = ROAD_STOPS.find((s) => s.id === ov.id);
      if (stop) {
        stop.label = (ov.shortName || ov.name || stop.label).toUpperCase();
        if (ov.side) stop.side = ov.side;
      }
    } else {
      const newEv: FestEvent = {
        id: ov.id as FestEvent['id'],
        name: ov.name || ov.id,
        shortName: ov.shortName || (ov.name || ov.id).toUpperCase(),
        tagline: ov.tagline || 'Techfiesta 26-27 • Leonida',
        description: ov.description || '',
        teamSize: ov.teamSize || '[TBA]',
        ...(ov.duration ? { duration: ov.duration } : {}),
        side: ov.side === 'right' ? 'right' : 'left',
        accentColor: ov.accentColor || '#00f0ff',
        accentHex: ov.accentHex ?? 0x00f0ff,
        tPos: ov.tPos ?? 0.73,
        ...(ov.rounds ? { rounds: ov.rounds } : {}),
        ...(ov.missions ? { missions: ov.missions } : {}),
        ...(ov.rules ? { rules: ov.rules } : {}),
        ...(ov.importantInstructions ? { importantInstructions: ov.importantInstructions } : {}),
        ...(ov.beforeYouArrive ? { beforeYouArrive: ov.beforeYouArrive } : {}),
      };
      EVENTS.push(newEv);
      const rulesIdx = ROAD_STOPS.findIndex((s) => s.id === 'rules');
      const newStop: RoadStop = {
        id: newEv.id,
        label: newEv.shortName.toUpperCase(),
        t: newEv.tPos,
        side: newEv.side,
      };
      if (rulesIdx >= 0) ROAD_STOPS.splice(rulesIdx, 0, newStop);
      else ROAD_STOPS.push(newStop);
    }
  }
}

export function loadLocalEventOverrides() {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(EVENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) applyEventOverrides(parsed);
    }
    const delRaw = window.localStorage.getItem(DELETED_EVENTS_STORAGE_KEY);
    if (delRaw) {
      const delParsed = JSON.parse(delRaw);
      if (Array.isArray(delParsed)) removeDeletedEvents(delParsed);
    }
  } catch {
    // ignore malformed localStorage
  }
}

loadLocalEventOverrides();

// Ensure every event has default Faculty & Student coordinator placeholders if not yet set
for (const ev of EVENTS) {
  if (!ev.facultyCoordinators || ev.facultyCoordinators.length === 0) {
    ev.facultyCoordinators = [{ name: '[Faculty Coordinator]', phone: '[Phone]' }];
  }
  if (!ev.studentCoordinators || ev.studentCoordinators.length === 0) {
    ev.studentCoordinators = [{ name: '[Student Coordinator]', phone: '[Phone]' }];
  }
}
