import type { ITheme, Terminal } from "@xterm/xterm";

export interface TerminalSemanticColors {
  error: string;
  warning: string;
  success: string;
  info: string;
  debug: string;
  ip: string;
  mac: string;
  command: string;
}

export interface TerminalTheme {
  id: string;
  label: string;
  description: string;
  /** Full xterm theme (16 ANSI + chrome colors). */
  xterm: ITheme;
  /** Semantic colors used for keyword highlighting + settings preview. */
  semantic: TerminalSemanticColors;
  /**
   * Recommended font pairing for this theme. `familyLabel` must match one of
   * TERMINAL_FONT_LABELS in the theme store. Shown as a one-click suggestion
   * in Settings — never applied automatically.
   */
  suggestedFont?: {
    familyLabel: string;
    size: number;
    lineHeight: number;
  };
}

const OBSIDIAN: TerminalTheme = {
  id: "obsidian",
  label: "Terminal Obsidian",
  description: "Default TermSH theme",
  xterm: {
    background: "#0a0e14",
    foreground: "#f0f6fc",
    cursor: "#00d2b4",
    cursorAccent: "#0a0e14",
    selectionBackground: "#00d2b433",
    black: "#161b22",
    red: "#f85149",
    green: "#3fb950",
    yellow: "#e3b341",
    blue: "#38bdf8",
    magenta: "#cbacff",
    cyan: "#2adec0",
    white: "#f0f6fc",
    brightBlack: "#6e7681",
    brightRed: "#ff7b72",
    brightGreen: "#56d364",
    brightYellow: "#e3b341",
    brightBlue: "#79c0ff",
    brightMagenta: "#d2a8ff",
    brightCyan: "#56d4dd",
    brightWhite: "#f0f6fc",
  },
  semantic: {
    error: "#f85149",
    warning: "#e3b341",
    success: "#3fb950",
    info: "#38bdf8",
    debug: "#cbacff",
    ip: "#2adec0",
    mac: "#56d4dd",
    command: "#00d2b4",
  },
};

export const TERMINAL_THEMES: TerminalTheme[] = [
  OBSIDIAN,
{"id":"tokyo-night","label":"Tokyo Night","description":"Tokyo Night","xterm":{"background":"#1a1b26","foreground":"#c0caf5","cursor":"#c0caf5","cursorAccent":"#1a1b26","selectionBackground":"#7aa2f755","black":"#1a1b26","red":"#f7768e","green":"#9ece6a","yellow":"#e0af68","blue":"#7aa2f7","magenta":"#bb9af7","cyan":"#7dcfff","white":"#c0caf5","brightBlack":"#777777","brightRed":"#f7768e","brightGreen":"#9ece6a","brightYellow":"#e0af68","brightBlue":"#7aa2f7","brightMagenta":"#bb9af7","brightCyan":"#7dcfff","brightWhite":"#c0caf5"},"semantic":{"error":"#f7768e","warning":"#e0af68","success":"#9ece6a","info":"#7aa2f7","debug":"#bb9af7","ip":"#7dcfff","mac":"#7dcfff","command":"#9ece6a"}},
{"id":"gruvbox","label":"Gruvbox Dark","description":"Gruvbox Dark","xterm":{"background":"#282828","foreground":"#ebdbb2","cursor":"#ebdbb2","cursorAccent":"#282828","selectionBackground":"#83a59855","black":"#282828","red":"#fb4934","green":"#b8bb26","yellow":"#fabd2f","blue":"#83a598","magenta":"#d3869b","cyan":"#8ec07c","white":"#ebdbb2","brightBlack":"#777777","brightRed":"#fb4934","brightGreen":"#b8bb26","brightYellow":"#fabd2f","brightBlue":"#83a598","brightMagenta":"#d3869b","brightCyan":"#8ec07c","brightWhite":"#ebdbb2"},"semantic":{"error":"#fb4934","warning":"#fabd2f","success":"#b8bb26","info":"#83a598","debug":"#d3869b","ip":"#8ec07c","mac":"#8ec07c","command":"#b8bb26"}},
{"id":"monokai","label":"Monokai","description":"Monokai","xterm":{"background":"#272822","foreground":"#f8f8f2","cursor":"#f8f8f2","cursorAccent":"#272822","selectionBackground":"#66d9ef55","black":"#272822","red":"#f92672","green":"#a6e22e","yellow":"#e6db74","blue":"#66d9ef","magenta":"#ae81ff","cyan":"#a1efe4","white":"#f8f8f2","brightBlack":"#777777","brightRed":"#f92672","brightGreen":"#a6e22e","brightYellow":"#e6db74","brightBlue":"#66d9ef","brightMagenta":"#ae81ff","brightCyan":"#a1efe4","brightWhite":"#f8f8f2"},"semantic":{"error":"#f92672","warning":"#e6db74","success":"#a6e22e","info":"#66d9ef","debug":"#ae81ff","ip":"#a1efe4","mac":"#a1efe4","command":"#a6e22e"}},
{"id":"catppuccin","label":"Catppuccin Mocha","description":"Catppuccin Mocha","xterm":{"background":"#1e1e2e","foreground":"#cdd6f4","cursor":"#cdd6f4","cursorAccent":"#1e1e2e","selectionBackground":"#89b4fa55","black":"#1e1e2e","red":"#f38ba8","green":"#a6e3a1","yellow":"#f9e2af","blue":"#89b4fa","magenta":"#cba6f7","cyan":"#94e2d5","white":"#cdd6f4","brightBlack":"#777777","brightRed":"#f38ba8","brightGreen":"#a6e3a1","brightYellow":"#f9e2af","brightBlue":"#89b4fa","brightMagenta":"#cba6f7","brightCyan":"#94e2d5","brightWhite":"#cdd6f4"},"semantic":{"error":"#f38ba8","warning":"#f9e2af","success":"#a6e3a1","info":"#89b4fa","debug":"#cba6f7","ip":"#94e2d5","mac":"#94e2d5","command":"#a6e3a1"}},
{"id":"amber","label":"Amber CRT","description":"Amber CRT","xterm":{"background":"#16130e","foreground":"#ffbf69","cursor":"#ffbf69","cursorAccent":"#16130e","selectionBackground":"#8eb8de55","black":"#16130e","red":"#ff6655","green":"#b6cf76","yellow":"#ffd080","blue":"#8eb8de","magenta":"#d6a0cf","cyan":"#a4d5cc","white":"#ffbf69","brightBlack":"#777777","brightRed":"#ff6655","brightGreen":"#b6cf76","brightYellow":"#ffd080","brightBlue":"#8eb8de","brightMagenta":"#d6a0cf","brightCyan":"#a4d5cc","brightWhite":"#ffbf69"},"semantic":{"error":"#ff6655","warning":"#ffd080","success":"#b6cf76","info":"#8eb8de","debug":"#d6a0cf","ip":"#a4d5cc","mac":"#a4d5cc","command":"#b6cf76"}},
{"id":"classic","label":"Classic Console","description":"Classic Console","xterm":{"background":"#101010","foreground":"#dddddd","cursor":"#dddddd","cursorAccent":"#101010","selectionBackground":"#5599ff55","black":"#101010","red":"#ff5555","green":"#55ff55","yellow":"#ffff55","blue":"#5599ff","magenta":"#ff55ff","cyan":"#55ffff","white":"#dddddd","brightBlack":"#777777","brightRed":"#ff5555","brightGreen":"#55ff55","brightYellow":"#ffff55","brightBlue":"#5599ff","brightMagenta":"#ff55ff","brightCyan":"#55ffff","brightWhite":"#dddddd"},"semantic":{"error":"#ff5555","warning":"#ffff55","success":"#55ff55","info":"#5599ff","debug":"#ff55ff","ip":"#55ffff","mac":"#55ffff","command":"#55ff55"}},
  {
    id: "termius-green",
    label: "Emerald Green",
    description: "Termius-style dark with green phosphor text",
    xterm: {
      background: "#14171c",
      foreground: "#5eeaa0",
      cursor: "#5eeaa0",
      cursorAccent: "#14171c",
      selectionBackground: "#5eeaa055",
      black: "#14171c",
      red: "#ff6b6b",
      green: "#5eeaa0",
      yellow: "#e5c07b",
      blue: "#7dd3fc",
      magenta: "#c4b5fd",
      cyan: "#5eead4",
      white: "#c9e8d6",
      brightBlack: "#566164",
      brightRed: "#ff8080",
      brightGreen: "#7dffa9",
      brightYellow: "#e5c07b",
      brightBlue: "#7dd3fc",
      brightMagenta: "#c4b5fd",
      brightCyan: "#5eead4",
      brightWhite: "#e6f7ec",
    },
    semantic: {
      error: "#ff6b6b",
      warning: "#e5c07b",
      success: "#5eeaa0",
      info: "#7dd3fc",
      debug: "#c4b5fd",
      ip: "#5eead4",
      mac: "#5eead4",
      command: "#7dffa9",
    },
    suggestedFont: {
      familyLabel: "JetBrains Mono",
      size: 13.5,
      lineHeight: 1.4,
    },
  },
  {
    id: "everforest",
    label: "Everforest",
    description: "Warm, low-contrast, easy on the eyes",
    xterm: {
      background: "#2b3339",
      foreground: "#d3c6aa",
      cursor: "#a7c080",
      cursorAccent: "#2b3339",
      selectionBackground: "#a7c08055",
      black: "#2b3339",
      red: "#e67e80",
      green: "#a7c080",
      yellow: "#dbbc7f",
      blue: "#7fbbb3",
      magenta: "#d699b6",
      cyan: "#83c092",
      white: "#d3c6aa",
      brightBlack: "#4a555c",
      brightRed: "#e67e80",
      brightGreen: "#a7c080",
      brightYellow: "#dbbc7f",
      brightBlue: "#7fbbb3",
      brightMagenta: "#d699b6",
      brightCyan: "#83c092",
      brightWhite: "#ede5d0",
    },
    semantic: {
      error: "#e67e80",
      warning: "#dbbc7f",
      success: "#a7c080",
      info: "#7fbbb3",
      debug: "#d699b6",
      ip: "#83c092",
      mac: "#83c092",
      command: "#a7c080",
    },
    suggestedFont: {
      familyLabel: "JetBrains Mono",
      size: 14,
      lineHeight: 1.45,
    },
  },
  {
    id: "one-dark",
    label: "One Dark",
    description: "Atom-inspired neutral dark",
    xterm: {
      background: "#282c34",
      foreground: "#abb2bf",
      cursor: "#528bff",
      cursorAccent: "#282c34",
      selectionBackground: "#528bff55",
      black: "#282c34",
      red: "#e06c75",
      green: "#98c379",
      yellow: "#e5c07b",
      blue: "#61afef",
      magenta: "#c678dd",
      cyan: "#56b6c2",
      white: "#abb2bf",
      brightBlack: "#5c6370",
      brightRed: "#e06c75",
      brightGreen: "#98c379",
      brightYellow: "#e5c07b",
      brightBlue: "#61afef",
      brightMagenta: "#c678dd",
      brightCyan: "#56b6c2",
      brightWhite: "#ffffff",
    },
    semantic: {
      error: "#e06c75",
      warning: "#e5c07b",
      success: "#98c379",
      info: "#61afef",
      debug: "#c678dd",
      ip: "#56b6c2",
      mac: "#56b6c2",
      command: "#61afef",
    },
  },
  {
    id: "dracula",
    label: "Dracula",
    description: "High-contrast purple dark",
    xterm: {
      background: "#282a36",
      foreground: "#f8f8f2",
      cursor: "#ff79c6",
      cursorAccent: "#282a36",
      selectionBackground: "#ff79c655",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff",
    },
    semantic: {
      error: "#ff5555",
      warning: "#f1fa8c",
      success: "#50fa7b",
      info: "#8be9fd",
      debug: "#bd93f9",
      ip: "#8be9fd",
      mac: "#8be9fd",
      command: "#ff79c6",
    },
  },
  {
    id: "nord",
    label: "Nord",
    description: "Cool low-contrast arctic",
    xterm: {
      background: "#2e3440",
      foreground: "#d8dee9",
      cursor: "#88c0d0",
      cursorAccent: "#2e3440",
      selectionBackground: "#88c0d055",
      black: "#3b4252",
      red: "#bf616a",
      green: "#a3be8c",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      magenta: "#b48ead",
      cyan: "#88c0d0",
      white: "#e5e9f0",
      brightBlack: "#4c566a",
      brightRed: "#bf616a",
      brightGreen: "#a3be8c",
      brightYellow: "#ebcb8b",
      brightBlue: "#81a1c1",
      brightMagenta: "#b48ead",
      brightCyan: "#8fbcbb",
      brightWhite: "#eceff4",
    },
    semantic: {
      error: "#bf616a",
      warning: "#ebcb8b",
      success: "#a3be8c",
      info: "#81a1c1",
      debug: "#b48ead",
      ip: "#88c0d0",
      mac: "#8fbcbb",
      command: "#88c0d0",
    },
  },
  {
    id: "solarized-dark",
    label: "Solarized Dark",
    description: "Classic sysadmin palette",
    xterm: {
      background: "#002b36",
      foreground: "#839496",
      cursor: "#2aa198",
      cursorAccent: "#002b36",
      selectionBackground: "#2aa19855",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#586e75",
      brightRed: "#cb4b16",
      brightGreen: "#586e75",
      brightYellow: "#657b83",
      brightBlue: "#839496",
      brightMagenta: "#6c71c4",
      brightCyan: "#93a1a1",
      brightWhite: "#fdf6e3",
    },
    semantic: {
      error: "#dc322f",
      warning: "#b58900",
      success: "#859900",
      info: "#268bd2",
      debug: "#6c71c4",
      ip: "#2aa198",
      mac: "#93a1a1",
      command: "#2aa198",
    },
  },
  {
    id: "light",
    label: "Paper Light",
    description: "Light theme for bright rooms",
    xterm: {
      background: "#ffffff",
      foreground: "#1a1a1a",
      cursor: "#007acc",
      cursorAccent: "#ffffff",
      selectionBackground: "#007acc33",
      black: "#1a1a1a",
      red: "#c1272d",
      green: "#1a7f37",
      yellow: "#9a6700",
      blue: "#007acc",
      magenta: "#8250df",
      cyan: "#1b7c83",
      white: "#f5f5f5",
      brightBlack: "#59636e",
      brightRed: "#d1242c",
      brightGreen: "#1a7f37",
      brightYellow: "#9a6700",
      brightBlue: "#007acc",
      brightMagenta: "#8250df",
      brightCyan: "#1b7c83",
      brightWhite: "#ffffff",
    },
    semantic: {
      error: "#c1272d",
      warning: "#9a6700",
      success: "#1a7f37",
      info: "#007acc",
      debug: "#8250df",
      ip: "#1b7c83",
      mac: "#1b7c83",
      command: "#007acc",
    },
  },
];

export const DEFAULT_TERMINAL_THEME_ID = "obsidian";

export function getTerminalTheme(id: string): TerminalTheme {
  return TERMINAL_THEMES.find((t) => t.id === id) ?? TERMINAL_THEMES[0];
}

export interface TerminalAppearance {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  cursorStyle: "bar" | "block" | "underline";
  cursorBlink: boolean;
}

/**
 * Applies theme + font to a live xterm instance without reconnecting.
 * Never touches the buffer — safe for curses apps.
 */
export function applyTerminalAppearance(
  term: Terminal,
  theme: TerminalTheme,
  font: TerminalAppearance
): void {
  term.options.theme = { ...theme.xterm };
  term.options.fontFamily = font.fontFamily;
  term.options.fontSize = font.fontSize;
  term.options.lineHeight = font.lineHeight;
  term.options.cursorStyle = font.cursorStyle;
  term.options.cursorBlink = font.cursorBlink;
  // xterm's canvas renderer caches rasterized glyphs in a texture atlas keyed
  // by the old font — without clearing it, a font-family change can silently
  // keep painting with stale glyph bitmaps until the next full repaint.
  try {
    term.clearTextureAtlas();
  } catch {
    // not supported by the active renderer — safe to ignore
  }
  term.refresh(0, term.rows - 1);
}
