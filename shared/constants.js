export const DEFAULT_SETTINGS = {
  githubToken: '',
  githubOwner: '',
  githubAvatarUrl: '',
  repoName: 'ewskills-solutions',
  branch: 'main',
  autoSync: true,
  includeProblemReadme: true,
  includeTestbench: true,
  folderLayout: 'track-problem', // 'track-problem' | 'flat'
  commitTemplate: 'feat({track}): solve "{title}" (#{id}) [{difficulty}]'
};

export const STORAGE_KEYS = {
  SETTINGS: 'ewskills_settings',
  SYNCED_TASKS: 'ewskills_synced_tasks',
  SYNC_HISTORY: 'ewskills_sync_history'
};

export const LANGUAGE_EXTENSIONS = {
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  verilog: 'v',
  systemverilog: 'sv',
  arduino: 'ino',
  python: 'py',
  plaintext: 'txt',
  text: 'txt'
};

export const LANGUAGE_LABELS = {
  c: 'Embedded C',
  cpp: 'C++',
  'c++': 'C++',
  verilog: 'Verilog',
  systemverilog: 'SystemVerilog',
  arduino: 'Arduino',
  python: 'Python'
};

export const TRACK_LABELS = {
  'embedded-c': 'Embedded C Programming',
  cpp: 'C++ for Embedded Systems',
  verilog: 'Verilog & RTL Design',
  arduino: 'Mastering Microcontrollers',
  'arduino-uno': 'Arduino Uno',
  esp32: 'ESP32 Basics',
  'esp32-advance': 'ESP32 Advanced',
  'component-skills': 'Component Skills',
  'circuit-protection': 'Circuit Protection',
  'digital-electronics-basics': 'Digital Electronics Basics',
  'digital-electronics-advanced': 'Digital Electronics Advanced',
  'electronics-circuit-design': 'Electronics Circuit Design'
};

export const MESSAGE_TYPES = {
  SYNC_SOLUTION: 'SYNC_SOLUTION',
  GET_STATE: 'GET_STATE',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  VERIFY_GITHUB: 'VERIFY_GITHUB',
  LIST_REPOS: 'LIST_REPOS',
  CREATE_REPO: 'CREATE_REPO',
  REBUILD_README: 'REBUILD_README',
  GET_CURRENT_TASK: 'GET_CURRENT_TASK',
  TRIGGER_MANUAL_SYNC: 'TRIGGER_MANUAL_SYNC'
};
