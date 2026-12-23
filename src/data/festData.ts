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

export interface FestEvent {
  id: 'web-designing' | 'leonida-launchpad' | 'ctf';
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
  { id: 'about', label: 'ABOUT LEONIDA', t: 0.12, side: 'right' },
  { id: 'web-designing', label: 'WEB DESIGNING', t: 0.24, side: 'left' },
  { id: 'leonida-launchpad', label: 'LAUNCHPAD', t: 0.38, side: 'right' },
  { id: 'ctf', label: 'CTF CYBER', t: 0.52, side: 'left' },
  { id: 'upcoming-event', label: 'NEW EVENT [TBA]', t: 0.66, side: 'right' },
  { id: 'crew', label: 'MEET THE CREW', t: 0.78, side: 'left' },
  { id: 'rules', label: 'INSTRUCTIONS', t: 0.87, side: 'right' },
  { id: 'register', label: 'JOIN THE HEIST', t: 0.96, side: 'center' },
];
