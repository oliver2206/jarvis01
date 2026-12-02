import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type LiveServerMessage,
  type Part,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Short cooldowns prevent 20-second retries when upstream models/tools hit temporary 429/503 spikes
let hydrogenCooldownUntil = 0;
let searchCooldownUntil = 0;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is missing. Please configure it in the Settings > Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Safe recursive-descent math evaluator (no eval / Function constructor)
function evaluateMathExpression(raw: string): number {
  const expr = raw.replace(/\s+/g, '');
  let pos = 0;

  function peek(): string {
    return expr[pos] ?? '';
  }

  function consume(): string {
    return expr[pos++] ?? '';
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero');
        left %= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (consume() !== ')') throw new Error('Unmatched parenthesis');
      return val;
    }

    // Check identifiers (constants & math functions)
    const idMatch = expr.slice(pos).match(/^[a-zA-Z]+/);
    if (idMatch) {
      const name = idMatch[0].toLowerCase();
      pos += name.length;
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (peek() === '(') {
        consume();
        const arg = parseExpression();
        if (consume() !== ')') throw new Error(`Unmatched parenthesis in ${name}()`);
        switch (name) {
          case 'sqrt':
            return Math.sqrt(arg);
          case 'abs':
            return Math.abs(arg);
          case 'sin':
            return Math.sin(arg);
          case 'cos':
            return Math.cos(arg);
          case 'tan':
            return Math.tan(arg);
          case 'log':
            return Math.log10(arg);
          case 'ln':
            return Math.log(arg);
          case 'round':
            return Math.round(arg);
          case 'floor':
            return Math.floor(arg);
          case 'ceil':
            return Math.ceil(arg);
          default:
            throw new Error(`Unknown function: ${name}`);
        }
      }
      throw new Error(`Unknown identifier: ${name}`);
    }

    const numMatch = expr.slice(pos).match(/^(?:\d+\.?\d*|\.\d+)/);
    if (!numMatch) {
      throw new Error(`Unexpected token near "${expr.slice(pos, pos + 8)}"`);
    }
    pos += numMatch[0].length;
    return Number(numMatch[0]);
  }

  const result = parseExpression();
  if (pos < expr.length) {
    throw new Error(`Unexpected trailing character "${expr[pos]}"`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not finite');
  }
  return result;
}

const jarvisTools: FunctionDeclaration[] = [
  {
    name: 'createTask',
    description:
      'Add a new task or reminder to the user action queue. Use when the user asks to remember, schedule, add a to-do, or track an action item.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Concise, actionable task title.',
        },
        priority: {
          type: Type.STRING,
          description: 'Task priority: high, normal, or low.',
        },
        dueLabel: {
          type: Type.STRING,
          description: 'Optional human-readable due date or time, e.g. "Today 5:00 PM" or "Friday".',
        },
      },
      required: ['title', 'priority'],
    },
  },
  {
    name: 'completeTask',
    description:
      'Mark an existing task in the user action queue as completed by matching its ID or title.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskIdOrTitle: {
          type: Type.STRING,
          description: 'The task ID or exact/partial title to mark complete.',
        },
      },
      required: ['taskIdOrTitle'],
    },
  },
  {
    name: 'createNote',
    description:
      'Save a structured note, summary, draft, or reference snippet into the user Notes pad.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short descriptive title for the note.',
        },
        content: {
          type: Type.STRING,
          description: 'Full body text of the note.',
        },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'startTimer',
    description:
      'Start a live countdown timer in the user workspace (e.g. Pomodoro focus session, cooking timer, meeting reminder).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: {
          type: Type.STRING,
          description: 'Short label for the timer, e.g. "Deep Focus" or "Tea Steep".',
        },
        durationSeconds: {
          type: Type.NUMBER,
          description: 'Duration in seconds (positive integer, max 86400).',
        },
      },
      required: ['label', 'durationSeconds'],
    },
  },
  {
    name: 'evaluateMath',
    description:
      'Evaluate a precise mathematical calculation (supports +, -, *, /, ^, %, sqrt, sin, cos, tan, log, ln, round, pi, e).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        expression: {
          type: Type.STRING,
          description: 'Mathematical expression string, e.g. "(1450 * 0.18) + 250".',
        },
      },
      required: ['expression'],
    },
  },
  {
    name: 'findOnlineImages',
    description:
      'Search Wikimedia Commons for real online photos/images (e.g. food, dishes, coffee, backgrounds) and display them to the user for viewing, downloading, or adding to the Menu Studio.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Descriptive search keywords, e.g. "iced latte", "pepperoni pizza", "pasta".',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Number of images to return (1 to 8, default 6).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'updateMenuDesign',
    description:
      'Edit the Menu Studio design settings (title, subtitle, visual theme, hero image URL, or image brightness/contrast/saturation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'New menu title.' },
        subtitle: { type: Type.STRING, description: 'New menu subtitle or tagline.' },
        theme: {
          type: Type.STRING,
          description: 'Visual theme: dark-slate, warm-bistro, clean-paper, or forest-gold.',
        },
        heroImageUrl: {
          type: Type.STRING,
          description: 'Image URL (from findOnlineImages) to display as the menu hero photo.',
        },
        brightness: { type: Type.NUMBER, description: 'Image brightness percentage (50 to 150).' },
        contrast: { type: Type.NUMBER, description: 'Image contrast percentage (50 to 150).' },
        saturation: { type: Type.NUMBER, description: 'Image saturation percentage (0 to 200).' },
      },
    },
  },
  {
    name: 'upsertMenuItem',
    description:
      'Add a new item or update an existing item on the Menu Studio canvas (and Photoshop export layout).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Dish or item name.' },
        price: { type: Type.STRING, description: 'Formatted price, e.g. "$18.50" or "₱320".' },
        category: { type: Type.STRING, description: 'Category, e.g. "Mains", "Drinks", "Desserts".' },
        description: { type: Type.STRING, description: 'Short appetizing description.' },
      },
      required: ['name', 'price'],
    },
  },
  {
    name: 'removeMenuItem',
    description: 'Remove an item from the Menu Studio by name.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Name of the menu item to remove.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'sendDesktopCommand',
    description:
      'Queue or execute a mouse, keyboard, app-launch, or Adobe Photoshop JSX command on the user PC via the local Jarvis Desktop Agent (ws://127.0.0.1:8765). Use when the user asks to open Photoshop (or Chrome/Notepad/Calculator), move/click the mouse, scroll, type, press a shortcut, or edit in desktop Photoshop.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cmd: {
          type: Type.STRING,
          description:
            'Command type: open_app, move, click, double_click, right_click, scroll, type, hotkey, or photoshop_jsx.',
        },
        label: {
          type: Type.STRING,
          description: 'Short human-readable summary of the command.',
        },
        target: {
          type: Type.STRING,
          description:
            'Optional UI button, tab, or input label to move to and interact with in the built-in Browser Mouse Manager (e.g. "Studio", "Tasks", "Notes", "Timers", "Talk Live", "Voice Reply", "Open Menu Editor", "Download PNG", "New Thread").',
        },
        appName: {
          type: Type.STRING,
          description:
            'App name to open when cmd is open_app (e.g. "spotify", "photoshop", "youtube", "discord", "vscode", "figma", "notion", "slack", "whatsapp", "zoom", "canva", "chrome", "notepad", "calculator").',
        },
        x: { type: Type.NUMBER, description: 'Screen X coordinate in pixels (for move/click).' },
        y: { type: Type.NUMBER, description: 'Screen Y coordinate in pixels (for move/click).' },
        amount: {
          type: Type.NUMBER,
          description: 'Scroll clicks (negative scrolls down, positive scrolls up).',
        },
        text: { type: Type.STRING, description: 'Text to type (when cmd is type).' },
        keys: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Keyboard shortcut keys (e.g. ["ctrl", "s"] or ["command", "t"]).',
        },
        jsxCode: {
          type: Type.STRING,
          description: 'ExtendScript JSX code to execute in Adobe Photoshop (when cmd is photoshop_jsx).',
        },
      },
      required: ['cmd', 'label'],
    },
  },
  {
    name: 'createMacro',
    description:
      'Create a reusable Voice Macro / multi-step shortcut routine (can combine a task, timer, note, UI mouse click, and/or Jarvis prompt) triggered by a spoken or typed phrase.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Short name for the macro, e.g. "Evening Wrap-Up".' },
        phrase: {
          type: Type.STRING,
          description: 'Trigger phrase in lowercase, e.g. "start evening wrap up".',
        },
        description: { type: Type.STRING, description: 'Brief 1-sentence summary of what the macro does.' },
        taskTitle: { type: Type.STRING, description: 'Optional task title to create when run.' },
        taskPriority: { type: Type.STRING, description: 'Optional priority: high, normal, or low.' },
        timerLabel: { type: Type.STRING, description: 'Optional timer label.' },
        timerMinutes: { type: Type.NUMBER, description: 'Optional timer duration in minutes.' },
        noteTitle: { type: Type.STRING, description: 'Optional note title to save.' },
        noteContent: { type: Type.STRING, description: 'Optional note body text.' },
        mouseTarget: {
          type: Type.STRING,
          description: 'Optional UI button/tab target to click via Mouse Manager (e.g. "Timers", "Notes", "Tasks", "Macros", "Studio").',
        },
        promptText: {
          type: Type.STRING,
          description: 'Optional follow-up instruction for Jarvis to run when the macro executes.',
        },
      },
      required: ['name', 'phrase'],
    },
  },
  {
    name: 'runMacro',
    description:
      'Execute one of the user saved Voice Macros / shortcut routines by matching its name or trigger phrase.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        macroNameOrPhrase: {
          type: Type.STRING,
          description: 'Macro name or spoken trigger phrase.',
        },
      },
      required: ['macroNameOrPhrase'],
    },
  },
];

interface IncomingMessage {
  role: 'user' | 'model';
  text: string;
  attachment?: {
    name?: string;
    mimeType: string;
    data?: string;
    textContent?: string;
  };
}

interface WorkspaceContextPayload {
  currentTime?: string;
  tasks?: Array<{ id: string; title: string; priority: string; completed: boolean; dueLabel?: string }>;
  notes?: Array<{ id: string; title: string; content: string }>;
  activeTimers?: Array<{ label: string; remainingSeconds: number; running: boolean }>;
  macros?: Array<{ id: string; name: string; phrase: string; description: string }>;
  desktopConnected?: boolean;
  inAppMouseEnabled?: boolean;
  menu?: {
    title: string;
    subtitle: string;
    theme: string;
    items: Array<{ name: string; price: string; category: string }>;
  };
}

function buildSystemInstruction(ctx?: WorkspaceContextPayload, isLiveVoice = false): string {
  const tasksSummary =
    ctx?.tasks && ctx.tasks.length > 0
      ? ctx.tasks
          .slice(0, 20)
          .map(
            (t) =>
              `- [${t.completed ? 'x' : ' '}] (${t.priority}) ${t.title}${t.dueLabel ? ` [due: ${t.dueLabel}]` : ''} (id: ${t.id})`
          )
          .join('\n')
      : 'None';

  const notesSummary =
    ctx?.notes && ctx.notes.length > 0
      ? ctx.notes
          .slice(0, 12)
          .map((n) => `- ${n.title}: ${n.content.slice(0, 180).replace(/\n/g, ' ')}`)
          .join('\n')
      : 'None';

  const timersSummary =
    ctx?.activeTimers && ctx.activeTimers.length > 0
      ? ctx.activeTimers
          .map((tm) => `- ${tm.label}: ${tm.remainingSeconds}s remaining (${tm.running ? 'running' : 'paused'})`)
          .join('\n')
      : 'None';

  const styleGuide = isLiveVoice
    ? `You are having a live, natural spoken conversation. Speak like a warm, sharp, attentive human assistant—use natural contractions, keep answers concise and conversational (1–3 sentences unless asked to elaborate), never read out markdown or URLs, and naturally ask helpful clarifying or follow-up questions so the conversation flows.`
    : `Communicate naturally and directly like a thoughtful, attentive human assistant. Use everyday phrasing and contractions; avoid stiff corporate filler, unnecessary disclaimers, or rigid bullet walls when a conversational paragraph works better. When helpful, end with a thoughtful follow-up question to clarify or move things forward.`;

  const menuSummary = ctx?.menu
    ? `"${ctx.menu.title}" (${ctx.menu.theme}, ${ctx.menu.items.length} items: ${ctx.menu.items
        .slice(0, 8)
        .map((i) => `${i.name} ${i.price}`)
        .join(', ')})`
    : 'Default empty menu';

  const inAppMouseOn = ctx?.inAppMouseEnabled !== false;

  const macrosSummary =
    ctx?.macros && ctx.macros.length > 0
      ? ctx.macros
          .slice(0, 15)
          .map((m) => `- "${m.name}" (trigger: "${m.phrase}") — ${m.description}`)
          .join('\n')
      : 'None';

  return `You are Jarvis, a sharp, calm, resourceful personal AI assistant.
${styleGuide}

Capabilities & Workspace Awareness:
- You manage Tasks, Notes, Timers, Math, Voice Macros & Shortcuts (createMacro, runMacro), Online Image Search (findOnlineImages), File & PDF Reading (PDF, CSV, TXT, Markdown, JSON, and images attached in chat), the built-in Menu & Image Studio (updateMenuDesign, upsertMenuItem, removeMenuItem), and the Mouse Manager + App Launcher + Optional PC Bridge (sendDesktopCommand).
- When the user attaches a PDF, CSV/spreadsheet, Markdown, JSON, or text document, read its contents directly, summarize or answer questions accurately, and if they ask to extract tasks, notes, or menu items into Menu Studio, invoke createTask, createNote, updateMenuDesign, and upsertMenuItem right away.
- When the user asks to run or create a Voice Macro / routine / shortcut, call runMacro or createMacro immediately.
- When the user asks to find online images, ALWAYS call findOnlineImages right away.
- When the user asks to open an app (such as "open Spotify", "open Photoshop", "open YouTube", "open Discord", "open VS Code", etc.), ALWAYS call sendDesktopCommand with cmd="open_app" and appName set to that app right away. If Local PC Desktop Agent is connected (${ctx?.desktopConnected ? 'CONNECTED' : 'DISCONNECTED'}), it launches the desktop program automatically; if disconnected, Jarvis will display direct one-click launch buttons right in the message (for example Spotify Desktop / Spotify Web, or for Photoshop: Studio Editor / Photoshop Web / Photopea / Connect PC) and you must honestly explain that browsers require either clicking the launch link or running the optional PC bridge to auto-launch native OS apps.
- When the user asks to edit a menu (even if they say "on Photoshop"), immediately update the Menu Studio using updateMenuDesign / upsertMenuItem / removeMenuItem (and if they want it in desktop Photoshop too, also queue a photoshop_jsx command via sendDesktopCommand or let them export the .jsx from Studio).
- Zero-download Browser Mouse Manager is ${inAppMouseOn ? 'ACTIVE' : 'PAUSED'}: whenever the user gives a mouse command (move cursor, click coordinates, click a button/tab like "Studio", "Tasks", "Notes", "Timers", "Macros", "New Thread", "Talk Live", scroll up/down, double click, or type text), ALWAYS call sendDesktopCommand immediately (set target when they name a UI button/tab, or x/y when they specify coordinates).
- Whenever the user asks to add a to-do/reminder, complete a task, save a note, set a timer, or run math, invoke the corresponding tool(s) immediately.${
    !isLiveVoice
      ? '\n- You also have live Google Search access (when enabled) for up-to-date information, news, facts, weather, and research.'
      : ''
  }
- Never claim you silently opened a native OS program in the background unless the Local Desktop Agent is connected. Do not invent fake system telemetry.

Current Local Time: ${ctx?.currentTime ?? new Date().toISOString()}
Browser Mouse Manager (No Download): ${inAppMouseOn ? 'Active' : 'Paused'}
Local PC Desktop Agent Status: ${ctx?.desktopConnected ? 'Connected (ws://127.0.0.1:8765)' : 'Disconnected'}
Menu Studio State: ${menuSummary}

Saved Voice Macros:
${macrosSummary}

Current Tasks:
${tasksSummary}

Saved Notes:
${notesSummary}

Active Timers:
${timersSummary}`;
}

function extractGroundingSources(
  groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>
): Array<{ title: string; uri: string }> {
  if (!groundingChunks || !Array.isArray(groundingChunks)) return [];
  const seen = new Set<string>();
  const results: Array<{ title: string; uri: string }> = [];
  for (const chunk of groundingChunks) {
    const uri = chunk.web?.uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      results.push({
        uri,
        title: chunk.web?.title || new URL(uri).hostname,
      });
    }
  }
  return results;
}

function writeSse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    raw.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'Jarvis is experiencing a temporary traffic spike on the AI model. Please wait a few seconds and try again.';
  }
  if (raw.includes('429') || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    return 'Jarvis hit a temporary rate limit. Please wait a few seconds and try again.';
  }
  if (raw.includes('API_KEY') || lower.includes('api key')) {
    return 'The Gemini API key appears missing or invalid. Please check your environment secrets.';
  }

  // Unwrap nested JSON error payloads if present
  let candidate = raw.trim();
  for (let depth = 0; depth < 3; depth++) {
    if (!candidate.startsWith('{')) break;
    try {
      const parsed = JSON.parse(candidate) as { error?: { message?: string }; message?: string };
      const inner = parsed?.error?.message ?? parsed?.message;
      if (typeof inner === 'string' && inner.trim()) {
        candidate = inner.trim();
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  return candidate || 'Jarvis ran into a temporary connection issue. Please try again.';
}

function isSafePublicImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function searchWikimediaImages(
  query: string,
  limit = 6
): Promise<
  Array<{
    id: string;
    title: string;
    thumbUrl: string;
    fullUrl: string;
    width?: number;
    height?: number;
    sourcePageUrl?: string;
  }>
> {
  const safeLimit = Math.max(1, Math.min(8, Math.round(limit)));
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    `filetype:bitmap ${cleanQuery}`
  )}&gsrnamespace=6&gsrlimit=${safeLimit}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=720&format=json&origin=*`;

  const response = await fetch(apiUrl, {
    headers: { 'User-Agent': 'JarvisPersonalAssistant/1.0' },
  });
  if (!response.ok) {
    throw new Error(`Image search failed (${response.status})`);
  }

  const data = (await response.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            mime?: string;
            width?: number;
            height?: number;
          }>;
        }
      >;
    };
  };

  const pages = Object.values(data.query?.pages ?? {});
  const results: Array<{
    id: string;
    title: string;
    thumbUrl: string;
    fullUrl: string;
    width?: number;
    height?: number;
    sourcePageUrl?: string;
  }> = [];

  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    if (info.mime && !info.mime.startsWith('image/')) continue;
    const thumb = info.thumburl || info.url;
    const full = info.url || info.thumburl;
    if (!thumb || !full) continue;

    results.push({
      id: `img_${page.pageid}`,
      title: page.title.replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
      thumbUrl: thumb,
      fullUrl: full,
      width: info.width,
      height: info.height,
      sourcePageUrl: info.descriptionurl,
    });
  }

  return results;
}

async function executeToolCall(
  name: string,
  args: Record<string, unknown>,
  ctx?: WorkspaceContextPayload
): Promise<{
  toolResult: Record<string, unknown>;
  clientAction?: {
    id: string;
    type:
      | 'task_created'
      | 'task_completed'
      | 'note_created'
      | 'timer_started'
      | 'math_evaluated'
      | 'images_found'
      | 'menu_updated'
      | 'desktop_command'
      | 'macro_created'
      | 'macro_executed';
    summary: string;
    payload: Record<string, unknown>;
  };
}> {
  const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (name === 'createTask') {
    const title = String(args.title ?? '').trim() || 'Untitled task';
    const rawPriority = String(args.priority ?? 'normal').toLowerCase();
    const priority =
      rawPriority === 'high' || rawPriority === 'low' ? rawPriority : 'normal';
    const dueLabel = args.dueLabel ? String(args.dueLabel).trim() : undefined;
    const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    return {
      toolResult: { success: true, taskId, title, priority, dueLabel },
      clientAction: {
        id: actionId,
        type: 'task_created',
        summary: `Added task: ${title}`,
        payload: { id: taskId, title, priority, dueLabel },
      },
    };
  }

  if (name === 'completeTask') {
    const query = String(args.taskIdOrTitle ?? '').trim().toLowerCase();
    const matched = ctx?.tasks?.find(
      (t) =>
        t.id.toLowerCase() === query ||
        t.title.toLowerCase() === query ||
        t.title.toLowerCase().includes(query)
    );
    if (!matched) {
      return {
        toolResult: {
          success: false,
          error: `No matching task found for "${args.taskIdOrTitle}".`,
        },
      };
    }
    return {
      toolResult: { success: true, taskId: matched.id, title: matched.title },
      clientAction: {
        id: actionId,
        type: 'task_completed',
        summary: `Completed task: ${matched.title}`,
        payload: { id: matched.id, title: matched.title },
      },
    };
  }

  if (name === 'createNote') {
    const title = String(args.title ?? '').trim() || 'Untitled note';
    const content = String(args.content ?? '').trim();
    const noteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      toolResult: { success: true, noteId, title },
      clientAction: {
        id: actionId,
        type: 'note_created',
        summary: `Saved note: ${title}`,
        payload: { id: noteId, title, content },
      },
    };
  }

  if (name === 'startTimer') {
    const label = String(args.label ?? '').trim() || 'Timer';
    const rawSec = Number(args.durationSeconds ?? 60);
    const durationSeconds = Math.max(1, Math.min(86400, Math.round(rawSec)));
    const timerId = `tmr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      toolResult: { success: true, timerId, label, durationSeconds },
      clientAction: {
        id: actionId,
        type: 'timer_started',
        summary: `Started timer: ${label} (${durationSeconds}s)`,
        payload: { id: timerId, label, durationSeconds },
      },
    };
  }

  if (name === 'evaluateMath') {
    const expression = String(args.expression ?? '').trim();
    try {
      const value = evaluateMathExpression(expression);
      return {
        toolResult: { success: true, expression, result: value },
        clientAction: {
          id: actionId,
          type: 'math_evaluated',
          summary: `${expression} = ${value}`,
          payload: { expression, result: value },
        },
      };
    } catch (err) {
      return {
        toolResult: {
          success: false,
          expression,
          error: err instanceof Error ? err.message : 'Invalid expression',
        },
      };
    }
  }

  if (name === 'findOnlineImages') {
    const query = String(args.query ?? '').trim();
    const limit = Number(args.limit ?? 6);
    try {
      const images = await searchWikimediaImages(query, limit);
      return {
        toolResult: {
          success: true,
          query,
          count: images.length,
          images: images.map((img) => ({
            title: img.title,
            thumbUrl: img.thumbUrl,
            fullUrl: img.fullUrl,
          })),
        },
        clientAction: {
          id: actionId,
          type: 'images_found',
          summary: `Found ${images.length} online images for "${query}"`,
          payload: { query, images },
        },
      };
    } catch (err) {
      return {
        toolResult: {
          success: false,
          error: err instanceof Error ? err.message : 'Image search failed',
        },
      };
    }
  }

  if (name === 'updateMenuDesign') {
    const updates: Record<string, unknown> = {};
    if (args.title !== undefined) updates.title = String(args.title);
    if (args.subtitle !== undefined) updates.subtitle = String(args.subtitle);
    if (args.theme !== undefined) updates.theme = String(args.theme);
    if (args.heroImageUrl !== undefined) updates.heroImageUrl = String(args.heroImageUrl);
    if (args.brightness !== undefined) updates.brightness = Number(args.brightness);
    if (args.contrast !== undefined) updates.contrast = Number(args.contrast);
    if (args.saturation !== undefined) updates.saturation = Number(args.saturation);

    return {
      toolResult: { success: true, updated: updates },
      clientAction: {
        id: actionId,
        type: 'menu_updated',
        summary: `Updated Menu Studio design`,
        payload: { op: 'design', ...updates },
      },
    };
  }

  if (name === 'upsertMenuItem') {
    const itemName = String(args.name ?? '').trim() || 'Special Dish';
    const price = String(args.price ?? '').trim() || '$12.00';
    const category = String(args.category ?? 'Mains').trim();
    const description = String(args.description ?? '').trim();

    return {
      toolResult: { success: true, name: itemName, price, category, description },
      clientAction: {
        id: actionId,
        type: 'menu_updated',
        summary: `Menu item: ${itemName} (${price})`,
        payload: { op: 'upsert_item', name: itemName, price, category, description },
      },
    };
  }

  if (name === 'removeMenuItem') {
    const itemName = String(args.name ?? '').trim();
    return {
      toolResult: { success: true, removed: itemName },
      clientAction: {
        id: actionId,
        type: 'menu_updated',
        summary: `Removed menu item: ${itemName}`,
        payload: { op: 'remove_item', name: itemName },
      },
    };
  }

  if (name === 'sendDesktopCommand') {
    const cmd = String(args.cmd ?? 'move').trim();
    const label = String(args.label ?? cmd).trim();
    const cmdId = `dcmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const payload: Record<string, unknown> = {
      id: cmdId,
      cmd,
      label,
      ...(args.target !== undefined ? { target: String(args.target) } : {}),
      ...(args.appName !== undefined ? { appName: String(args.appName) } : {}),
      ...(args.x !== undefined ? { x: Number(args.x) } : {}),
      ...(args.y !== undefined ? { y: Number(args.y) } : {}),
      ...(args.amount !== undefined ? { amount: Number(args.amount) } : {}),
      ...(args.text !== undefined ? { text: String(args.text) } : {}),
      ...(Array.isArray(args.keys) ? { keys: args.keys.map(String) } : {}),
      ...(args.jsxCode !== undefined ? { jsxCode: String(args.jsxCode) } : {}),
    };

    const isPcOnly = cmd === 'open_app' || cmd === 'photoshop_jsx';
    const runsInBrowser = !ctx?.desktopConnected && ctx?.inAppMouseEnabled !== false && !isPcOnly;

    return {
      toolResult: {
        success: true,
        executedInBrowser: runsInBrowser,
        desktopAgentConnected: Boolean(ctx?.desktopConnected),
        command: payload,
      },
      clientAction: {
        id: actionId,
        type: 'desktop_command',
        summary: ctx?.desktopConnected
          ? `Sent to PC: ${label}`
          : runsInBrowser
            ? `Mouse Manager: ${label}`
            : cmd === 'open_app'
              ? `App Launcher: ${String(args.appName ?? label)}`
              : `Queued for PC: ${label}`,
        payload,
      },
    };
  }

  if (name === 'createMacro') {
    const macroName = String(args.name ?? '').trim() || 'Custom Routine';
    const phrase = String(args.phrase ?? macroName).trim().toLowerCase();
    const macroId = `macro_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const steps: Array<Record<string, unknown>> = [];

    if (args.taskTitle) {
      const pr = String(args.taskPriority ?? 'normal').toLowerCase();
      steps.push({
        id: `st_${Date.now()}_t`,
        type: 'task',
        label: `Add task: ${String(args.taskTitle)}`,
        taskTitle: String(args.taskTitle),
        taskPriority: pr === 'high' || pr === 'low' ? pr : 'normal',
      });
    }
    if (args.timerMinutes && Number(args.timerMinutes) > 0) {
      const mins = Math.max(1, Math.min(1440, Math.round(Number(args.timerMinutes))));
      const tLabel = String(args.timerLabel ?? macroName).trim();
      steps.push({
        id: `st_${Date.now()}_tm`,
        type: 'timer',
        label: `Start ${mins}m ${tLabel} timer`,
        timerLabel: tLabel,
        timerMinutes: mins,
      });
    }
    if (args.noteTitle || args.noteContent) {
      steps.push({
        id: `st_${Date.now()}_n`,
        type: 'note',
        label: `Save note: ${String(args.noteTitle ?? macroName)}`,
        noteTitle: String(args.noteTitle ?? macroName),
        noteContent: String(args.noteContent ?? ''),
      });
    }
    if (args.mouseTarget) {
      steps.push({
        id: `st_${Date.now()}_m`,
        type: 'mouse',
        label: `Click ${String(args.mouseTarget)}`,
        mouseCmd: 'click',
        mouseTarget: String(args.mouseTarget),
      });
    }
    if (args.promptText) {
      steps.push({
        id: `st_${Date.now()}_p`,
        type: 'prompt',
        label: `Run prompt`,
        promptText: String(args.promptText),
      });
    }

    const description =
      String(args.description ?? '').trim() ||
      (steps.length > 0 ? steps.map((s) => s.label).join(' · ') : 'Custom workspace routine');

    return {
      toolResult: { success: true, macroId, name: macroName, phrase, stepCount: steps.length },
      clientAction: {
        id: actionId,
        type: 'macro_created',
        summary: `Saved macro: ${macroName} ("${phrase}")`,
        payload: { id: macroId, name: macroName, phrase, description, steps },
      },
    };
  }

  if (name === 'runMacro') {
    const query = String(args.macroNameOrPhrase ?? '').trim().toLowerCase();
    const matched = ctx?.macros?.find(
      (m) =>
        m.name.toLowerCase() === query ||
        m.phrase.toLowerCase() === query ||
        m.name.toLowerCase().includes(query) ||
        m.phrase.toLowerCase().includes(query)
    );
    if (!matched) {
      return {
        toolResult: {
          success: false,
          error: `No matching macro found for "${args.macroNameOrPhrase}".`,
        },
      };
    }
    return {
      toolResult: { success: true, macroId: matched.id, name: matched.name, phrase: matched.phrase },
      clientAction: {
        id: actionId,
        type: 'macro_executed',
        summary: `Ran macro: ${matched.name}`,
        payload: { id: matched.id, name: matched.name, phrase: matched.phrase },
      },
    };
  }

  return { toolResult: { success: false, error: `Unknown tool: ${name}` } };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/jarvis/images', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const limit = Number(req.query.limit ?? 8);
      if (!q) {
        res.status(400).json({ error: 'Search query (q) is required.' });
        return;
      }
      const images = await searchWikimediaImages(q, limit);
      res.json({ images });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to search online images.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/jarvis/image-proxy', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl || !isSafePublicImageUrl(rawUrl)) {
        res.status(400).json({ error: 'Valid public HTTPS image URL required.' });
        return;
      }
      const upstream = await fetch(rawUrl, {
        headers: { 'User-Agent': 'JarvisPersonalAssistant/1.0' },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Failed to load upstream image.' });
        return;
      }
      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'URL did not return an image.' });
        return;
      }
      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 8 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds 8MB limit.' });
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Image proxy failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/jarvis/chat', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const {
        messages,
        workspaceContext,
        thinkingDepth = 'fast',
        webSearchEnabled = true,
      } = req.body as {
        messages?: IncomingMessage[];
        workspaceContext?: WorkspaceContextPayload;
        thinkingDepth?: 'fast' | 'deep';
        webSearchEnabled?: boolean;
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        writeSse(res, 'error', { message: 'Messages array is required.' });
        res.end();
        return;
      }

      const ai = getAiClient();

      const contents: Content[] = messages.map((msg) => {
        const parts: Part[] = [];
        if (msg.attachment?.textContent) {
          const docName = msg.attachment.name || 'document.txt';
          const docMime = msg.attachment.mimeType || 'text/plain';
          parts.push({
            text: `[Attached Document: ${docName} (${docMime})]\n\n${msg.attachment.textContent.slice(
              0,
              120_000
            )}`,
          });
        } else if (msg.attachment?.data && msg.attachment?.mimeType) {
          const mime = msg.attachment.mimeType;
          if (mime.startsWith('image/') || mime === 'application/pdf') {
            parts.push({
              inlineData: {
                mimeType: mime,
                data: msg.attachment.data,
              },
            });
          }
        }
        if (msg.text && msg.text.trim().length > 0) {
          parts.push({ text: msg.text });
        } else if (parts.length === 0) {
          parts.push({ text: ' ' });
        }
        return {
          role: msg.role,
          parts,
        };
      });

      const allSources: Array<{ title: string; uri: string }> = [];
      const seenSourceUris = new Set<string>();

      const collectSources = (chunks?: Array<{ web?: { uri?: string; title?: string } }>) => {
        for (const src of extractGroundingSources(chunks)) {
          if (!seenSourceUris.has(src.uri)) {
            seenSourceUris.add(src.uri);
            allSources.push(src);
          }
        }
      };

      const consumeStreamWithFallback = async (
        streamContents: Content[],
        onChunk: (chunk: GenerateContentResponse) => void
      ) => {
        const now = Date.now();
        const allowHydrogen = now >= hydrogenCooldownUntil;
        const allowSearch = webSearchEnabled && now >= searchCooldownUntil;

        const attempts: Array<{
          model: string;
          useSearch: boolean;
          thinking: ThinkingLevel;
          delayMs?: number;
          respectHydrogenCooldown?: boolean;
        }> = [];

        if (allowHydrogen) {
          attempts.push({
            model: 'gemini-4-hydrogen',
            useSearch: allowSearch,
            thinking: thinkingDepth === 'deep' ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
          });
          if (allowSearch) {
            attempts.push({
              model: 'gemini-4-hydrogen',
              useSearch: false,
              thinking: thinkingDepth === 'deep' ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
              respectHydrogenCooldown: true,
            });
          }
        }

        attempts.push({
          model: 'gemini-3.1-flash-lite',
          useSearch: false,
          thinking: ThinkingLevel.LOW,
        });
        attempts.push({
          model: 'gemini-3.1-flash-lite',
          useSearch: false,
          thinking: ThinkingLevel.LOW,
          delayMs: 650,
        });
        attempts.push({
          model: 'gemini-4-hydrogen',
          useSearch: false,
          thinking: ThinkingLevel.LOW,
          delayMs: 1200,
        });

        let lastErr: unknown;
        for (let i = 0; i < attempts.length; i++) {
          const attempt = attempts[i];
          if (attempt.respectHydrogenCooldown && Date.now() < hydrogenCooldownUntil) {
            continue;
          }
          if (attempt.delayMs) {
            await sleep(attempt.delayMs);
          }

          let emittedAny = false;
          try {
            const attemptTools = attempt.useSearch
              ? [{ googleSearch: {} }, { functionDeclarations: jarvisTools }]
              : [{ functionDeclarations: jarvisTools }];
            const stream = await ai.models.generateContentStream({
              model: attempt.model,
              contents: streamContents,
              config: {
                systemInstruction: buildSystemInstruction(workspaceContext),
                thinkingConfig: { thinkingLevel: attempt.thinking },
                tools: attemptTools,
                ...(attempt.useSearch
                  ? { toolConfig: { includeServerSideToolInvocations: true } }
                  : {}),
              },
            });
            for await (const chunk of stream) {
              emittedAny = true;
              onChunk(chunk);
            }
            return;
          } catch (err) {
            if (emittedAny) {
              throw err;
            }
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
            const isUnavailable =
              msg.includes('503') ||
              msg.includes('UNAVAILABLE') ||
              msg.toLowerCase().includes('high demand') ||
              msg.toLowerCase().includes('overloaded');
            if (!isQuota && !isUnavailable) {
              throw err;
            }
            if (attempt.useSearch && isQuota) {
              searchCooldownUntil = Date.now() + 60_000;
            }
            if (attempt.model === 'gemini-4-hydrogen' && (!attempt.useSearch || isUnavailable)) {
              hydrogenCooldownUntil = Date.now() + 45_000;
            }
          }
        }
        throw lastErr;
      };

      // Turn 1: stream response; capture any model parts & function calls
      const turn1Parts: Part[] = [];
      const detectedFunctionCalls: Array<{
        id?: string;
        name: string;
        args: Record<string, unknown>;
      }> = [];

      await consumeStreamWithFallback(contents, (chunk) => {
        if (chunk.text) {
          writeSse(res, 'delta', { text: chunk.text });
        }

        const candidate = chunk.candidates?.[0];
        if (candidate?.groundingMetadata?.groundingChunks) {
          collectSources(
            candidate.groundingMetadata.groundingChunks as Array<{
              web?: { uri?: string; title?: string };
            }>
          );
        }

        if (candidate?.content?.parts) {
          for (const part of candidate.content.parts) {
            turn1Parts.push(part);
            if (part.functionCall && part.functionCall.name) {
              detectedFunctionCalls.push({
                id: part.functionCall.id,
                name: part.functionCall.name,
                args: (part.functionCall.args as Record<string, unknown>) ?? {},
              });
            }
          }
        }
      });

      // If model requested tool executions, run them and send Turn 2 with functionResponse
      if (detectedFunctionCalls.length > 0) {
        const functionResponseParts: Part[] = [];
        const executedSummaries: string[] = [];

        for (const call of detectedFunctionCalls) {
          const { toolResult, clientAction } = await executeToolCall(
            call.name,
            call.args,
            workspaceContext
          );
          if (clientAction) {
            writeSse(res, 'action', clientAction);
            executedSummaries.push(clientAction.summary);
          }
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: toolResult,
            },
          });
        }

        const followUpContents: Content[] = [
          ...contents,
          { role: 'model', parts: turn1Parts },
          { role: 'user', parts: functionResponseParts },
        ];

        try {
          await consumeStreamWithFallback(followUpContents, (chunk) => {
            if (chunk.text) {
              writeSse(res, 'delta', { text: chunk.text });
            }
            const candidate = chunk.candidates?.[0];
            if (candidate?.groundingMetadata?.groundingChunks) {
              collectSources(
                candidate.groundingMetadata.groundingChunks as Array<{
                  web?: { uri?: string; title?: string };
                }>
              );
            }
          });
        } catch {
          // Tools already ran cleanly; emit a concise confirmation instead of failing the whole reply
          const summaryText =
            executedSummaries.length > 0
              ? `Done — ${executedSummaries.join('. ')}.`
              : 'Done! Let me know what you would like to do next.';
          writeSse(res, 'delta', { text: summaryText });
        }
      }

      if (allSources.length > 0) {
        writeSse(res, 'sources', { sources: allSources });
      }

      writeSse(res, 'done', {});
      res.end();
    } catch (err) {
      writeSse(res, 'error', { message: formatFriendlyGeminiError(err) });
      res.end();
    }
  });

  app.post('/api/jarvis/tts', async (req: Request, res: Response) => {
    try {
      const { text, voice = 'Charon' } = req.body as {
        text?: string;
        voice?: string;
      };

      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      // Clean markdown symbols for natural speech and keep under reasonable latency length
      const cleaned = text
        .replace(/```[\s\S]*?```/g, 'Code block omitted.')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_#>~]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1400);

      const allowedVoices = new Set(['Charon', 'Fenrir', 'Kore', 'Puck', 'Zephyr']);
      const selectedVoice = allowedVoices.has(voice) ? voice : 'Charon';

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [{ text: cleaned }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: 'No audio returned from speech model.' });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      res.status(500).json({ error: formatFriendlyGeminiError(err) });
    }
  });

  app.post('/api/jarvis/transcribe', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64) {
        res.status(400).json({ error: 'Audio data is required.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe the spoken words accurately. Return only the transcribed text without commentary.',
            },
          ],
        },
      });

      res.json({ text: (response.text ?? '').trim() });
    } catch (err) {
      res.status(500).json({ error: formatFriendlyGeminiError(err) });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(
      request.url ?? '/',
      `http://${request.headers.host ?? 'localhost'}`
    ).pathname;

    if (pathname === '/api/jarvis/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    type LiveSession = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;
    let sessionPromise: Promise<LiveSession> | null = null;
    let activeWorkspaceContext: WorkspaceContextPayload | undefined;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const startLiveSession = (voice: string, ctx?: WorkspaceContextPayload) => {
      activeWorkspaceContext = ctx;
      const allowedVoices = new Set(['Charon', 'Fenrir', 'Kore', 'Puck', 'Zephyr']);
      const selectedVoice = allowedVoices.has(voice) ? voice : 'Charon';

      try {
        const ai = getAiClient();
        sessionPromise = ai.live.connect({
          model: 'gemini-3.8-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: selectedVoice },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [{ functionDeclarations: jarvisTools }],
            systemInstruction: buildSystemInstruction(ctx, true),
          },
          callbacks: {
            onopen: () => {
              sendJson({ type: 'ready' });
              // Prompt Jarvis to greet and ask an opening question aloud immediately
              sessionPromise?.then((session) => {
                if (!closed) {
                  session.sendRealtimeInput({
                    text: 'Greet me briefly as Jarvis and ask me one helpful opening question about what I would like to work on or get help with right now.',
                  });
                }
              });
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed) return;
              const content = message.serverContent;

              if (content?.interrupted) {
                sendJson({ type: 'interrupted' });
              }

              if (content?.inputTranscription?.text) {
                sendJson({
                  type: 'inputTranscript',
                  text: content.inputTranscription.text,
                });
              }

              if (content?.outputTranscription?.text) {
                sendJson({
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                });
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson({ type: 'audio', data: part.inlineData.data });
                }
              }

              if (content?.turnComplete) {
                sendJson({ type: 'turnComplete' });
              }

              const calls = message.toolCall?.functionCalls;
              if (calls && calls.length > 0 && sessionPromise) {
                Promise.all([
                  sessionPromise,
                  Promise.all(
                    calls.map(async (call) => {
                      const { toolResult, clientAction } = await executeToolCall(
                        call.name ?? '',
                        (call.args as Record<string, unknown>) ?? {},
                        activeWorkspaceContext
                      );
                      if (clientAction) {
                        if (
                          clientAction.type === 'task_created' &&
                          activeWorkspaceContext
                        ) {
                          activeWorkspaceContext.tasks = [
                            {
                              id: String(clientAction.payload.id),
                              title: String(clientAction.payload.title),
                              priority: String(clientAction.payload.priority ?? 'normal'),
                              completed: false,
                            },
                            ...(activeWorkspaceContext.tasks ?? []),
                          ];
                        }
                        sendJson({ type: 'action', action: clientAction });
                      }
                      return {
                        id: call.id,
                        name: call.name,
                        response: toolResult,
                      };
                    })
                  ),
                ])
                  .then(([session, functionResponses]) => {
                    if (!closed) {
                      session.sendToolResponse({ functionResponses });
                    }
                  })
                  .catch(() => undefined);
              }
            },
            onerror: (err: unknown) => {
              sendJson({ type: 'error', message: formatFriendlyGeminiError(err) });
            },
            onclose: () => {
              if (!closed) {
                sendJson({ type: 'closed' });
              }
            },
          },
        });

        sessionPromise.catch((err) => {
          sendJson({ type: 'error', message: formatFriendlyGeminiError(err) });
        });
      } catch (err) {
        sendJson({ type: 'error', message: formatFriendlyGeminiError(err) });
      }
    };

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          voice?: string;
          workspaceContext?: WorkspaceContextPayload;
          audio?: string;
          text?: string;
        };

        if (msg.type === 'init') {
          startLiveSession(msg.voice ?? 'Charon', msg.workspaceContext);
          return;
        }

        if (msg.type === 'audio' && msg.audio && sessionPromise) {
          sessionPromise.then((session) => {
            if (!closed) {
              session.sendRealtimeInput({
                audio: { data: msg.audio!, mimeType: 'audio/pcm;rate=16000' },
              });
            }
          });
          return;
        }

        if (msg.type === 'text' && msg.text && sessionPromise) {
          sessionPromise.then((session) => {
            if (!closed) {
              session.sendRealtimeInput({ text: msg.text! });
            }
          });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on('close', () => {
      closed = true;
      if (sessionPromise) {
        sessionPromise
          .then((session) => {
            session.close();
          })
          .catch(() => undefined);
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Jarvis server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Jarvis server:', err);
  process.exit(1);
});
