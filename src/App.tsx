import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  AudioLines,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Menu,
  Mic,
  MicOff,
  PanelRight,
  PanelRightClose,
  Paperclip,
  PhoneOff,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ContextPanel, type ContextTab } from './components/ContextPanel';
import { JarvisCursorOverlay } from './components/JarvisCursorOverlay';
import { JarvisOrb } from './components/JarvisOrb';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { StudioModal, type StudioSection } from './components/StudioModal';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import type {
  ChatMessage,
  ChatThread,
  DesktopCmdType,
  DesktopCommand,
  JarvisVoice,
  MenuDesign,
  MenuItem,
  MenuTheme,
  MessageAttachment,
  NoteItem,
  OnlineImageResult,
  TaskItem,
  TaskPriority,
  ThinkingDepth,
  TimerItem,
  ToolActionRecord,
  VoiceMacro,
  WebSource,
} from './types';
import { resolveAppLaunchTarget } from './utils/appLauncher';
import { playTimerChime, SpeechPlayer } from './utils/audio';
import {
  formatFileSize,
  getAttachmentKindLabel,
  isImageMime,
  readAttachedFile,
} from './utils/fileReader';
import {
  clampViewportPoint,
  findTargetElement,
  scrollNearestContainer,
  setReactControlValue,
} from './utils/inAppMouse';
import { LiveVoiceClient } from './utils/liveAudio';

const STORAGE_KEYS = {
  THREADS: 'jarvis_threads_v1',
  ACTIVE_THREAD: 'jarvis_active_thread_v1',
  TASKS: 'jarvis_tasks_v1',
  NOTES: 'jarvis_notes_v1',
  MENU: 'jarvis_menu_v1',
  MACROS: 'jarvis_macros_v1',
  VOICE_ENABLED: 'jarvis_voice_enabled_v1',
  VOICE_NAME: 'jarvis_voice_name_v1',
};

const DEFAULT_MACROS: VoiceMacro[] = [
  {
    id: 'macro_morning_sprint',
    name: 'Morning Sprint',
    phrase: 'start morning sprint',
    description: 'Add a top-priority review task and start a 25m Focus Sprint timer.',
    createdAt: 1700000000000,
    steps: [
      {
        id: 'st_ms_1',
        type: 'task',
        label: 'Add task: Review top 3 priorities',
        taskTitle: 'Review top 3 priorities for today',
        taskPriority: 'high',
      },
      {
        id: 'st_ms_2',
        type: 'timer',
        label: 'Start 25m Morning Sprint timer',
        timerLabel: 'Morning Sprint',
        timerMinutes: 25,
      },
    ],
  },
  {
    id: 'macro_menu_photos',
    name: 'Menu Photo Prep',
    phrase: 'prep menu photos',
    description: 'Find online drink and dish photos and open Menu Studio.',
    createdAt: 1700000001000,
    steps: [
      {
        id: 'st_mp_1',
        type: 'mouse',
        label: 'Click Studio',
        mouseCmd: 'click',
        mouseTarget: 'Studio',
      },
      {
        id: 'st_mp_2',
        type: 'prompt',
        label: 'Search cafe drink photos',
        promptText:
          'Find me 6 online photos of signature cafe drinks and dishes so I can add them to Menu Studio.',
      },
    ],
  },
  {
    id: 'macro_quick_note',
    name: 'Quick Note Capture',
    phrase: 'capture quick idea',
    description: 'Open Notes tab and log a ready-to-edit idea template.',
    createdAt: 1700000002000,
    steps: [
      {
        id: 'st_qn_1',
        type: 'note',
        label: 'Save Quick Idea note',
        noteTitle: 'Quick Idea',
        noteContent: 'Captured via Voice Macro — add your notes or action items here.',
      },
      {
        id: 'st_qn_2',
        type: 'mouse',
        label: 'Click Notes',
        mouseCmd: 'click',
        mouseTarget: 'Notes',
      },
    ],
  },
];

const DEFAULT_MENU: MenuDesign = {
  title: 'Artisan Bistro',
  subtitle: 'Seasonal Kitchen & Espresso Bar',
  theme: 'dark-slate',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  items: [
    {
      id: 'mi_default_1',
      name: 'Signature Iced Latte',
      price: '$5.50',
      category: 'Drinks',
      description: 'Double-shot single-origin espresso over cold microfoam milk',
    },
    {
      id: 'mi_default_2',
      name: 'Truffle Tagliatelle',
      price: '$19.00',
      category: 'Mains',
      description: 'Handmade ribbon pasta, black truffle butter, aged parmesan',
    },
    {
      id: 'mi_default_3',
      name: 'Roasted Berry Tart',
      price: '$8.50',
      category: 'Desserts',
      description: 'Crisp almond pastry with vanilla bean mascarpone',
    },
  ],
};

function createEmptyThread(): ChatThread {
  return {
    id: `thread_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Conversation',
    updatedAt: Date.now(),
    messages: [],
  };
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatDisplayError(raw: string): string {
  const lower = raw.toLowerCase();
  if (
    raw.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'Jarvis is experiencing a temporary traffic spike right now. Click Retry or try again in a few seconds.';
  }
  if (raw.includes('429') || lower.includes('resource_exhausted')) {
    return 'Jarvis hit a temporary rate limit. Wait a few seconds and click Retry.';
  }
  return raw;
}

const STARTER_PROMPTS = [
  {
    title: 'Edit a menu & find online photos',
    description: 'Search real food/drink photos online and apply them to the Menu Studio or Photoshop .jsx.',
    prompt:
      'Find me online images of iced coffee and update my Menu Studio title to Harbor Cafe with an Iced Caramel Latte for $5.75.',
  },
  {
    title: 'Have Jarvis question & plan my day',
    description: 'Let Jarvis ask you quick questions to organize priorities and tasks.',
    prompt:
      'Ask me 2 or 3 quick, natural questions to understand what I need to get done today so you can organize my priorities and tasks.',
  },
  {
    title: 'Research with live web sources',
    description: 'Search current events, documentation, or comparisons with citations.',
    prompt:
      'Summarize the most notable developments in AI developer tools this week with verified sources.',
  },
  {
    title: 'Start a timed focus sprint',
    description: 'Launch a 25-minute timer and log your primary objective.',
    prompt: 'Start a 25 minute Focus Sprint timer and add a high-priority task to ship my key milestone.',
  },
];

interface BrowserSpeechRecognitionEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function App() {
  const [threads, setThreads] = useState<ChatThread[]>(() => {
    const saved = loadJson<ChatThread[]>(STORAGE_KEYS.THREADS, []);
    return saved.length > 0 ? saved : [createEmptyThread()];
  });

  const [activeThreadId, setActiveThreadId] = useState<string>(() => {
    const savedId = localStorage.getItem(STORAGE_KEYS.ACTIVE_THREAD);
    return savedId || '';
  });

  const [tasks, setTasks] = useState<TaskItem[]>(() =>
    loadJson<TaskItem[]>(STORAGE_KEYS.TASKS, [])
  );
  const [notes, setNotes] = useState<NoteItem[]>(() =>
    loadJson<NoteItem[]>(STORAGE_KEYS.NOTES, [])
  );
  const [timers, setTimers] = useState<TimerItem[]>([]);

  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.VOICE_ENABLED, true)
  );
  const [selectedVoice, setSelectedVoice] = useState<JarvisVoice>(() =>
    loadJson<JarvisVoice>(STORAGE_KEYS.VOICE_NAME, 'Charon')
  );

  const [thinkingDepth, setThinkingDepth] = useState<ThinkingDepth>('fast');
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(true);

  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<MessageAttachment | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // Voice recording state
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Real-time duplex Live Voice state
  const [liveStatus, setLiveStatus] = useState<'off' | 'connecting' | 'active'>('off');
  const [liveMicMuted, setLiveMicMuted] = useState(false);
  const [liveSpeaking, setLiveSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  // Responsive panels & Studio
  const [showLeftDrawer, setShowLeftDrawer] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [contextTab, setContextTab] = useState<ContextTab>('tasks');

  // Menu Studio, Online Images & PC Desktop Agent bridge
  const [menu, setMenu] = useState<MenuDesign>(() =>
    loadJson<MenuDesign>(STORAGE_KEYS.MENU, DEFAULT_MENU)
  );
  const [foundImages, setFoundImages] = useState<OnlineImageResult[]>([]);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioSection, setStudioSection] = useState<StudioSection>('menu');
  const [desktopConnected, setDesktopConnected] = useState(false);
  const [desktopInfo, setDesktopInfo] = useState<string | null>(null);
  const [desktopCommands, setDesktopCommands] = useState<DesktopCommand[]>([]);
  const [inAppMouseEnabled, setInAppMouseEnabled] = useState(true);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [cursorClicking, setCursorClicking] = useState(false);
  const [cursorActionLabel, setCursorActionLabel] = useState<string | undefined>(undefined);
  const [brokenInlineImages, setBrokenInlineImages] = useState<Record<string, boolean>>({});
  const [macros, setMacros] = useState<VoiceMacro[]>(() =>
    loadJson<VoiceMacro[]>(STORAGE_KEYS.MACROS, DEFAULT_MACROS)
  );
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Live clock for empty state
  const [now, setNow] = useState(() => new Date());

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const speechPlayerRef = useRef<SpeechPlayer | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const liveClientRef = useRef<LiveVoiceClient | null>(null);
  const liveUserMsgIdRef = useRef<string | null>(null);
  const liveModelMsgIdRef = useRef<string | null>(null);
  const activeThreadIdRef = useRef<string>('');
  const desktopWsRef = useRef<WebSocket | null>(null);
  const desktopConnectedRef = useRef<boolean>(false);
  const inAppMouseEnabledRef = useRef<boolean>(true);
  const cursorPosRef = useRef<{ x: number; y: number } | null>(null);
  const cursorClickTimerRef = useRef<number | null>(null);
  const macrosRef = useRef<VoiceMacro[]>(macros);
  const sendMessageRef = useRef<
    (overridePrompt?: string, overrideAttachment?: MessageAttachment | null) => Promise<void>
  >(async () => {});

  // Initialize SpeechPlayer & unmount cleanup
  useEffect(() => {
    speechPlayerRef.current = new SpeechPlayer((playingId) => {
      setSpeakingMessageId(playingId);
    });
    return () => {
      speechPlayerRef.current?.stop();
      liveClientRef.current?.disconnect();
      desktopWsRef.current?.close();
      if (cursorClickTimerRef.current !== null) {
        window.clearTimeout(cursorClickTimerRef.current);
      }
    };
  }, []);

  // Ensure activeThreadId points to a valid thread
  const activeThread = useMemo(() => {
    return threads.find((t) => t.id === activeThreadId) ?? threads[0];
  }, [threads, activeThreadId]);

  useEffect(() => {
    if (activeThread && activeThread.id !== activeThreadId) {
      setActiveThreadId(activeThread.id);
    }
  }, [activeThread, activeThreadId]);

  // Persist to localStorage
  useEffect(() => {
    try {
      // Strip large base64 & document payloads from localStorage history to stay safely under quota
      const sanitized = threads.map((t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.attachment
            ? {
                ...m,
                attachment: {
                  name: m.attachment.name,
                  mimeType: m.attachment.mimeType,
                  data: '',
                  ...(m.attachment.sizeBytes ? { sizeBytes: m.attachment.sizeBytes } : {}),
                },
              }
            : m
        ),
      }));
      localStorage.setItem(STORAGE_KEYS.THREADS, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors
    }
  }, [threads]);

  useEffect(() => {
    if (activeThread?.id) {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_THREAD, activeThread.id);
    }
  }, [activeThread?.id]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  }, [notes]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.MENU, JSON.stringify(menu));
  }, [menu]);

  useEffect(() => {
    macrosRef.current = macros;
    try {
      localStorage.setItem(STORAGE_KEYS.MACROS, JSON.stringify(macros));
    } catch {
      // Ignore storage quota errors
    }
  }, [macros]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.VOICE_ENABLED, JSON.stringify(voiceReplyEnabled));
  }, [voiceReplyEnabled]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.VOICE_NAME, JSON.stringify(selectedVoice));
  }, [selectedVoice]);

  // Live clock tick (every 15s) & active timers tick (every 1s)
  useEffect(() => {
    const clockId = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(clockId);
  }, []);

  useEffect(() => {
    const hasRunning = timers.some((t) => t.running && t.remainingSeconds > 0);
    if (!hasRunning) return;

    const timerId = setInterval(() => {
      let chimeTriggered = false;
      setTimers((prev) =>
        prev.map((t) => {
          if (!t.running || t.remainingSeconds <= 0) return t;
          const next = t.remainingSeconds - 1;
          if (next === 0) {
            chimeTriggered = true;
            return { ...t, remainingSeconds: 0, running: false };
          }
          return { ...t, remainingSeconds: next };
        })
      );
      if (chimeTriggered) {
        playTimerChime();
      }
    }, 1000);

    return () => clearInterval(timerId);
  }, [timers]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, isStreaming]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  // Workspace CRUD handlers
  const addTask = useCallback((title: string, priority: TaskPriority, dueLabel?: string, customId?: string) => {
    const newTask: TaskItem = {
      id: customId ?? `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      priority,
      dueLabel,
      completed: false,
      createdAt: Date.now(),
    };
    setTasks((prev) => [newTask, ...prev]);
  }, []);

  const toggleTask = useCallback((id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  }, []);

  const deleteTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addNote = useCallback((title: string, content: string, customId?: string) => {
    const newNote: NoteItem = {
      id: customId ?? `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      content,
      updatedAt: Date.now(),
    };
    setNotes((prev) => [newNote, ...prev]);
  }, []);

  const updateNote = useCallback((id: string, title: string, content: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, title, content, updatedAt: Date.now() } : n))
    );
  }, []);

  const deleteNote = useCallback((id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const startTimer = useCallback((label: string, durationSeconds: number, customId?: string) => {
    const newTimer: TimerItem = {
      id: customId ?? `tmr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      durationSeconds,
      remainingSeconds: durationSeconds,
      running: true,
      createdAt: Date.now(),
    };
    setTimers((prev) => [newTimer, ...prev]);
  }, []);

  const toggleTimer = useCallback((id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id && t.remainingSeconds > 0 ? { ...t, running: !t.running } : t
      )
    );
  }, []);

  const resetTimer = useCallback((id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, remainingSeconds: t.durationSeconds, running: false } : t
      )
    );
  }, []);

  const deleteTimer = useCallback((id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addMacro = useCallback(
    (macroData: Omit<VoiceMacro, 'id' | 'createdAt'>, customId?: string) => {
      const id = customId || `macro_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const entry: VoiceMacro = {
        ...macroData,
        id,
        phrase: macroData.phrase.trim().toLowerCase(),
        createdAt: Date.now(),
      };
      setMacros((prev) => {
        if (prev.some((m) => m.id === id)) return prev;
        return [entry, ...prev];
      });
    },
    []
  );

  const deleteMacro = useCallback((id: string) => {
    setMacros((prev) => prev.filter((m) => m.id !== id));
  }, []);

  // TTS Playback
  const speakMessage = useCallback(
    async (messageId: string, text: string) => {
      if (speakingMessageId === messageId) {
        speechPlayerRef.current?.stop();
        return;
      }
      if (!text.trim()) return;

      speechPlayerRef.current?.unlock();
      setTtsLoadingId(messageId);
      try {
        const res = await fetch('/api/jarvis/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: selectedVoice }),
        });
        if (!res.ok) {
          throw new Error('Speech synthesis failed');
        }
        const data = (await res.json()) as { audioBase64?: string };
        if (data.audioBase64) {
          await speechPlayerRef.current?.playBase64Wav(data.audioBase64, messageId);
        } else {
          speechPlayerRef.current?.speakWithBrowserFallback(text, messageId);
        }
      } catch {
        // Fallback to browser speech synthesis if TTS request fails
        speechPlayerRef.current?.speakWithBrowserFallback(text, messageId);
      } finally {
        setTtsLoadingId(null);
      }
    },
    [selectedVoice, speakingMessageId]
  );

  const openStudio = useCallback((section: StudioSection = 'menu') => {
    setStudioSection(section);
    setStudioOpen(true);
  }, []);

  const connectDesktopAgent = useCallback(() => {
    if (
      desktopWsRef.current &&
      (desktopWsRef.current.readyState === WebSocket.OPEN ||
        desktopWsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      const ws = new WebSocket('ws://127.0.0.1:8765');
      desktopWsRef.current = ws;

      ws.onopen = () => {
        desktopConnectedRef.current = true;
        setDesktopConnected(true);
        setDesktopInfo('ws://127.0.0.1:8765');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as {
            type?: string;
            id?: string;
            ok?: boolean;
            detail?: string;
            error?: string;
            platform?: string;
            screenWidth?: number;
            screenHeight?: number;
            screen?: { width?: number; height?: number };
          };
          if (data.type === 'hello') {
            const w = data.screenWidth ?? data.screen?.width;
            const h = data.screenHeight ?? data.screen?.height;
            const dims = w && h ? ` · ${w}x${h}` : '';
            setDesktopInfo(`${data.platform ?? 'Desktop'}${dims}`);
          } else if (data.type === 'result' && data.id) {
            setDesktopCommands((prev) =>
              prev.map((c) =>
                c.id === data.id
                  ? {
                      ...c,
                      status: data.ok ? 'executed' : 'error',
                      detail: data.ok ? data.detail : data.error || 'Execution failed',
                    }
                  : c
              )
            );
          }
        } catch {
          // Ignore malformed agent frame
        }
      };

      ws.onerror = () => {
        desktopConnectedRef.current = false;
        setDesktopConnected(false);
        setDesktopInfo(null);
      };

      ws.onclose = () => {
        desktopConnectedRef.current = false;
        setDesktopConnected(false);
        setDesktopInfo(null);
        desktopWsRef.current = null;
      };
    } catch {
      desktopConnectedRef.current = false;
      setDesktopConnected(false);
      setDesktopInfo(null);
    }
  }, []);

  const disconnectDesktopAgent = useCallback(() => {
    desktopWsRef.current?.close();
    desktopWsRef.current = null;
    desktopConnectedRef.current = false;
    setDesktopConnected(false);
    setDesktopInfo(null);
  }, []);

  const toggleInAppMouse = useCallback(() => {
    setInAppMouseEnabled((prev) => {
      const next = !prev;
      inAppMouseEnabledRef.current = next;
      return next;
    });
  }, []);

  const executeInAppMouse = useCallback(
    (cmdData: Omit<DesktopCommand, 'id' | 'status' | 'createdAt'>, id: string) => {
      const triggerRipple = () => {
        if (cursorClickTimerRef.current !== null) {
          window.clearTimeout(cursorClickTimerRef.current);
        }
        setCursorClicking(true);
        cursorClickTimerRef.current = window.setTimeout(() => {
          setCursorClicking(false);
        }, 380);
      };

      const finishCommand = (detail: string, status: 'executed' | 'error' = 'executed') => {
        setDesktopCommands((prev) =>
          prev.map((c) => (c.id === id ? { ...c, status, detail } : c))
        );
      };

      setCursorActionLabel(cmdData.label);

      if (cmdData.cmd === 'scroll') {
        const pt =
          cmdData.x !== undefined && cmdData.y !== undefined
            ? clampViewportPoint(cmdData.x, cmdData.y)
            : cursorPosRef.current ??
              clampViewportPoint(window.innerWidth / 2, window.innerHeight / 2);
        cursorPosRef.current = pt;
        setCursorPos(pt);
        triggerRipple();
        const scrollResult = scrollNearestContainer(cmdData.amount ?? -360);
        finishCommand(`Browser Mouse Manager: ${scrollResult}`);
        return;
      }

      if (cmdData.cmd === 'type') {
        let inputEl: HTMLInputElement | HTMLTextAreaElement | null = null;
        if (cmdData.target) {
          const found = findTargetElement(cmdData.target);
          if (found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement) {
            inputEl = found;
          }
        }
        if (!inputEl) {
          const active = document.activeElement;
          if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
            inputEl = active;
          } else {
            inputEl = textareaRef.current;
          }
        }

        if (inputEl) {
          const rect = inputEl.getBoundingClientRect();
          const pt = clampViewportPoint(
            rect.left + Math.min(rect.width / 2, 120),
            rect.top + rect.height / 2
          );
          cursorPosRef.current = pt;
          setCursorPos(pt);
          triggerRipple();
          const textToType = cmdData.text ?? '';
          window.setTimeout(() => {
            inputEl?.focus();
            if (inputEl === textareaRef.current) {
              setInput(textToType);
            } else if (inputEl) {
              setReactControlValue(inputEl, textToType);
            }
          }, 160);
          finishCommand('Browser Mouse Manager: Typed into input');
        } else {
          finishCommand('Browser Mouse Manager: No editable input found on screen', 'error');
        }
        return;
      }

      if (cmdData.cmd === 'hotkey') {
        const keys = cmdData.keys ?? [];
        const combo = keys.map((k) => k.toLowerCase()).join('+');
        if (combo === 'escape' || combo === 'esc') {
          setStudioOpen(false);
        }
        finishCommand(`Browser Mouse Manager: Pressed ${keys.join(' + ') || 'hotkey'}`);
        return;
      }

      let targetEl: HTMLElement | null = null;
      if (cmdData.target) {
        targetEl = findTargetElement(cmdData.target);
      }

      let pt: { x: number; y: number };
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        pt = clampViewportPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      } else if (cmdData.x !== undefined && cmdData.y !== undefined) {
        pt = clampViewportPoint(cmdData.x, cmdData.y);
      } else {
        pt = clampViewportPoint(window.innerWidth / 2, window.innerHeight / 2);
      }

      cursorPosRef.current = pt;
      setCursorPos(pt);

      if (cmdData.cmd === 'move') {
        finishCommand(
          targetEl
            ? `Browser Mouse Manager: Moved pointer to "${cmdData.target}" (${pt.x}, ${pt.y})`
            : `Browser Mouse Manager: Moved pointer to (${pt.x}, ${pt.y})`
        );
        return;
      }

      triggerRipple();
      window.setTimeout(() => {
        const elAtPoint =
          targetEl ?? (document.elementFromPoint(pt.x, pt.y) as HTMLElement | null);

        if (
          elAtPoint &&
          elAtPoint !== document.body &&
          elAtPoint !== document.documentElement &&
          elAtPoint.dataset.mouseIgnore !== 'true'
        ) {
          if (cmdData.cmd === 'double_click') {
            elAtPoint.click();
            elAtPoint.dispatchEvent(
              new MouseEvent('dblclick', { bubbles: true, cancelable: true })
            );
          } else if (cmdData.cmd === 'right_click') {
            elAtPoint.dispatchEvent(
              new MouseEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                clientX: pt.x,
                clientY: pt.y,
              })
            );
          } else if (
            elAtPoint instanceof HTMLInputElement ||
            elAtPoint instanceof HTMLTextAreaElement
          ) {
            elAtPoint.focus();
          } else {
            elAtPoint.click();
          }
          finishCommand(
            targetEl
              ? `Browser Mouse Manager: Clicked "${cmdData.target}" at (${pt.x}, ${pt.y})`
              : `Browser Mouse Manager: Clicked at (${pt.x}, ${pt.y})`
          );
        } else {
          finishCommand(`Browser Mouse Manager: Pointer tapped at (${pt.x}, ${pt.y})`);
        }
      }, 180);
    },
    []
  );

  const sendDesktopCommand = useCallback(
    (
      cmdData: Omit<DesktopCommand, 'id' | 'status' | 'createdAt'>,
      customId?: string
    ) => {
      const id = customId ?? `dcmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const ws = desktopWsRef.current;
      const isOpen = Boolean(ws && ws.readyState === WebSocket.OPEN);
      const isPcOnly = cmdData.cmd === 'open_app' || cmdData.cmd === 'photoshop_jsx';
      const useBrowserMouse = !isOpen && !isPcOnly && inAppMouseEnabledRef.current;

      const entry: DesktopCommand = {
        ...cmdData,
        id,
        executionMode: isOpen ? 'pc' : useBrowserMouse ? 'browser' : 'pc',
        status: isOpen ? 'sent' : useBrowserMouse ? 'executed' : 'queued',
        detail: isOpen
          ? 'Sent to local desktop agent'
          : useBrowserMouse
            ? 'Executed in Browser Mouse Manager (no download)'
            : 'Requires optional local PC bridge (jarvis_desktop_agent.py)',
        createdAt: Date.now(),
      };

      setDesktopCommands((prev) => [entry, ...prev].slice(0, 50));

      if (isOpen && ws) {
        ws.send(
          JSON.stringify({
            id,
            cmd: cmdData.cmd,
            ...(cmdData.appName !== undefined ? { appName: cmdData.appName } : {}),
            ...(cmdData.target !== undefined ? { target: cmdData.target } : {}),
            ...(cmdData.x !== undefined ? { x: cmdData.x } : {}),
            ...(cmdData.y !== undefined ? { y: cmdData.y } : {}),
            ...(cmdData.amount !== undefined ? { amount: cmdData.amount } : {}),
            ...(cmdData.text !== undefined ? { text: cmdData.text } : {}),
            ...(cmdData.keys !== undefined ? { keys: cmdData.keys } : {}),
            ...(cmdData.jsxCode !== undefined ? { jsxCode: cmdData.jsxCode } : {}),
          })
        );
      } else if (useBrowserMouse) {
        executeInAppMouse(cmdData, id);
      }
    },
    [executeInAppMouse]
  );

  const sendDesktopCommandRef = useRef(sendDesktopCommand);
  useEffect(() => {
    sendDesktopCommandRef.current = sendDesktopCommand;
  }, [sendDesktopCommand]);

  const executeMacro = useCallback(
    (macro: VoiceMacro): string[] => {
      const ranLabels: string[] = [];
      let followUpPrompt: string | null = null;

      for (const step of macro.steps) {
        if (step.type === 'task') {
          addTask(step.taskTitle || step.label, step.taskPriority ?? 'normal');
          ranLabels.push(step.label);
        } else if (step.type === 'timer') {
          const mins = Math.max(1, Number(step.timerMinutes ?? 15));
          startTimer(step.timerLabel || macro.name, mins * 60);
          ranLabels.push(step.label);
        } else if (step.type === 'note') {
          addNote(step.noteTitle || macro.name, step.noteContent || '');
          ranLabels.push(step.label);
        } else if (step.type === 'mouse') {
          sendDesktopCommandRef.current({
            cmd: step.mouseCmd ?? 'click',
            label: step.label,
            ...(step.mouseTarget ? { target: step.mouseTarget } : {}),
          });
          ranLabels.push(step.label);
        } else if (step.type === 'prompt' && step.promptText?.trim()) {
          followUpPrompt = step.promptText.trim();
          ranLabels.push(step.label);
        }
      }

      if (followUpPrompt) {
        const promptCopy = followUpPrompt;
        window.setTimeout(() => {
          void sendMessageRef.current(promptCopy);
        }, 80);
      }

      return ranLabels;
    },
    [addNote, addTask, startTimer]
  );

  const runMacroById = useCallback(
    (id: string) => {
      const macro = macrosRef.current.find((m) => m.id === id);
      if (!macro) return;
      const ranLabels = executeMacro(macro);
      const hasPromptStep = macro.steps.some((s) => s.type === 'prompt' && s.promptText?.trim());
      if (!hasPromptStep && activeThreadIdRef.current) {
        const targetId = activeThreadIdRef.current;
        const summaryText =
          ranLabels.length > 0
            ? `Ran macro **${macro.name}** (${ranLabels.join(' · ')}).`
            : `Ran macro **${macro.name}**.`;
        const confirmMsg: ChatMessage = {
          id: `msg_${Date.now()}_macro`,
          role: 'model',
          text: summaryText,
          timestamp: Date.now(),
          actions: [
            {
              id: `act_macro_${Date.now()}`,
              type: 'macro_executed',
              summary: `Ran macro: ${macro.name}`,
              payload: { id: macro.id, name: macro.name, phrase: macro.phrase },
            },
          ],
        };
        setThreads((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, updatedAt: Date.now(), messages: [...t.messages, confirmMsg] }
              : t
          )
        );
      }
    },
    [executeMacro]
  );

  // Handle tool actions emitted by Jarvis server
  const applyToolAction = useCallback(
    (action: ToolActionRecord) => {
      const p = action.payload;
      if (action.type === 'task_created') {
        addTask(
          String(p.title ?? 'Untitled task'),
          (p.priority as TaskPriority) ?? 'normal',
          p.dueLabel ? String(p.dueLabel) : undefined,
          String(p.id ?? '')
        );
        setContextTab('tasks');
      } else if (action.type === 'task_completed') {
        const targetId = String(p.id ?? '');
        setTasks((prev) =>
          prev.map((t) => (t.id === targetId ? { ...t, completed: true } : t))
        );
        setContextTab('tasks');
      } else if (action.type === 'note_created') {
        addNote(
          String(p.title ?? 'Untitled note'),
          String(p.content ?? ''),
          String(p.id ?? '')
        );
        setContextTab('notes');
      } else if (action.type === 'timer_started') {
        startTimer(
          String(p.label ?? 'Timer'),
          Number(p.durationSeconds ?? 60),
          String(p.id ?? '')
        );
        setContextTab('timers');
      } else if (action.type === 'images_found') {
        const images = Array.isArray(p.images) ? (p.images as OnlineImageResult[]) : [];
        if (images.length > 0) {
          setFoundImages(images);
        }
      } else if (action.type === 'menu_updated') {
        const op = String(p.op ?? '');
        if (op === 'design') {
          setMenu((prev) => {
            const rawTheme = String(p.theme ?? prev.theme);
            const validTheme: MenuTheme =
              rawTheme === 'warm-bistro' ||
              rawTheme === 'clean-paper' ||
              rawTheme === 'forest-gold' ||
              rawTheme === 'dark-slate'
                ? rawTheme
                : prev.theme;
            return {
              ...prev,
              ...(p.title !== undefined ? { title: String(p.title) } : {}),
              ...(p.subtitle !== undefined ? { subtitle: String(p.subtitle) } : {}),
              theme: validTheme,
              ...(p.heroImageUrl !== undefined
                ? { heroImageUrl: String(p.heroImageUrl) || undefined }
                : {}),
              ...(p.brightness !== undefined
                ? { brightness: Math.max(50, Math.min(150, Number(p.brightness))) }
                : {}),
              ...(p.contrast !== undefined
                ? { contrast: Math.max(50, Math.min(150, Number(p.contrast))) }
                : {}),
              ...(p.saturation !== undefined
                ? { saturation: Math.max(0, Math.min(200, Number(p.saturation))) }
                : {}),
            };
          });
        } else if (op === 'upsert_item') {
          const itemName = String(p.name ?? '').trim();
          const price = String(p.price ?? '').trim();
          const category = String(p.category ?? 'Mains').trim();
          const description = String(p.description ?? '').trim();
          if (itemName) {
            setMenu((prev) => {
              const idx = prev.items.findIndex(
                (it) => it.name.toLowerCase() === itemName.toLowerCase()
              );
              if (idx >= 0) {
                const nextItems = [...prev.items];
                nextItems[idx] = {
                  ...nextItems[idx],
                  name: itemName,
                  price: price || nextItems[idx].price,
                  category: category || nextItems[idx].category,
                  description: description || nextItems[idx].description,
                };
                return { ...prev, items: nextItems };
              }
              const added: MenuItem = {
                id: `mi_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                name: itemName,
                price: price || '$12.00',
                category: category || 'Mains',
                description,
              };
              return { ...prev, items: [...prev.items, added] };
            });
          }
        } else if (op === 'remove_item') {
          const targetName = String(p.name ?? '').trim().toLowerCase();
          if (targetName) {
            setMenu((prev) => ({
              ...prev,
              items: prev.items.filter((it) => it.name.toLowerCase() !== targetName),
            }));
          }
        }
        setContextTab('studio');
      } else if (action.type === 'desktop_command') {
        const cmd = String(p.cmd ?? 'move') as DesktopCmdType;
        const label = String(p.label ?? cmd);
        sendDesktopCommandRef.current(
          {
            cmd,
            label,
            ...(p.appName !== undefined ? { appName: String(p.appName) } : {}),
            ...(p.target !== undefined ? { target: String(p.target) } : {}),
            ...(p.x !== undefined ? { x: Number(p.x) } : {}),
            ...(p.y !== undefined ? { y: Number(p.y) } : {}),
            ...(p.amount !== undefined ? { amount: Number(p.amount) } : {}),
            ...(p.text !== undefined ? { text: String(p.text) } : {}),
            ...(Array.isArray(p.keys) ? { keys: p.keys.map(String) } : {}),
            ...(p.jsxCode !== undefined ? { jsxCode: String(p.jsxCode) } : {}),
          },
          p.id ? String(p.id) : undefined
        );
        if (
          cmd === 'photoshop_jsx' ||
          (cmd === 'open_app' && resolveAppLaunchTarget(String(p.appName ?? ''))?.builtinStudio)
        ) {
          setContextTab('studio');
        }
      } else if (action.type === 'macro_created') {
        const macroId = String(p.id ?? '');
        const macroName = String(p.name ?? 'Custom Routine');
        const phrase = String(p.phrase ?? macroName).toLowerCase();
        const description = String(p.description ?? 'Saved voice macro');
        const rawSteps = Array.isArray(p.steps) ? (p.steps as VoiceMacro['steps']) : [];
        addMacro(
          {
            name: macroName,
            phrase,
            description,
            steps: rawSteps,
          },
          macroId || undefined
        );
        setContextTab('macros');
      } else if (action.type === 'macro_executed') {
        const targetId = String(p.id ?? '');
        const targetName = String(p.name ?? '').toLowerCase();
        const targetPhrase = String(p.phrase ?? '').toLowerCase();
        const matched = macrosRef.current.find(
          (m) =>
            (targetId && m.id === targetId) ||
            (targetName && m.name.toLowerCase() === targetName) ||
            (targetPhrase && m.phrase.toLowerCase() === targetPhrase)
        );
        if (matched) {
          executeMacro(matched);
        }
        setContextTab('macros');
      }
    },
    [addMacro, addNote, addTask, executeMacro, startTimer]
  );

  const sendMessage = useCallback(
    async (overridePrompt?: string, overrideAttachment?: MessageAttachment | null) => {
      const activeAttachment = overrideAttachment !== undefined ? overrideAttachment : attachment;
      const textToSend = (overridePrompt ?? input).trim();
      if ((!textToSend && !activeAttachment) || isStreaming || !activeThread) return;

      // Instant exact trigger-phrase execution for Voice Macros
      if (!activeAttachment && !overridePrompt && liveStatus !== 'active') {
        const normalized = textToSend
          .toLowerCase()
          .replace(/^(run|trigger|execute)\s+/i, '')
          .trim();
        const matchedMacro = macrosRef.current.find(
          (m) => m.phrase.trim().toLowerCase() === normalized
        );
        if (matchedMacro) {
          const ranLabels = executeMacro(matchedMacro);
          const hasPromptStep = matchedMacro.steps.some(
            (s) => s.type === 'prompt' && s.promptText?.trim()
          );
          const targetId = activeThread.id;
          const isFirst = activeThread.messages.length === 0;
          const userMsg: ChatMessage = {
            id: `msg_${Date.now()}_u`,
            role: 'user',
            text: textToSend,
            timestamp: Date.now(),
          };
          const modelMsg: ChatMessage = {
            id: `msg_${Date.now()}_a`,
            role: 'model',
            text: hasPromptStep
              ? `Triggered macro **${matchedMacro.name}** — running its steps now.`
              : `Executed macro **${matchedMacro.name}**${
                  ranLabels.length > 0 ? `: ${ranLabels.join(' · ')}.` : '.'
                }`,
            timestamp: Date.now(),
            actions: [
              {
                id: `act_macro_${Date.now()}`,
                type: 'macro_executed',
                summary: `Ran macro: ${matchedMacro.name}`,
                payload: {
                  id: matchedMacro.id,
                  name: matchedMacro.name,
                  phrase: matchedMacro.phrase,
                },
              },
            ],
          };
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetId
                ? {
                    ...t,
                    title: isFirst ? textToSend.slice(0, 42) : t.title,
                    updatedAt: Date.now(),
                    messages: [...t.messages, userMsg, modelMsg],
                  }
                : t
            )
          );
          setInput('');
          setContextTab('macros');
          return;
        }
      }

      // If Live Voice is active and there is no attachment, send the question directly into the live call
      if (liveStatus === 'active' && !activeAttachment && liveClientRef.current) {
        const sentLive = liveClientRef.current.sendText(textToSend);
        if (sentLive) {
          const targetId = activeThread.id;
          const isFirst = activeThread.messages.length === 0;
          const liveUserMsg: ChatMessage = {
            id: `msg_${Date.now()}_u`,
            role: 'user',
            text: textToSend,
            timestamp: Date.now(),
          };
          liveUserMsgIdRef.current = null;
          liveModelMsgIdRef.current = null;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetId
                ? {
                    ...t,
                    title: isFirst ? textToSend.slice(0, 42) : t.title,
                    updatedAt: Date.now(),
                    messages: [...t.messages, liveUserMsg],
                  }
                : t
            )
          );
          if (!overridePrompt) setInput('');
          return;
        }
      }

      if (voiceReplyEnabled) {
        speechPlayerRef.current?.unlock();
      }

      const userMsgId = `msg_${Date.now()}_u`;
      const assistantMsgId = `msg_${Date.now()}_a`;

      const userMessage: ChatMessage = {
        id: userMsgId,
        role: 'user',
        text:
          textToSend ||
          (activeAttachment
            ? `Analyze attached ${getAttachmentKindLabel(activeAttachment.mimeType, activeAttachment.name)}: ${activeAttachment.name}`
            : ''),
        timestamp: Date.now(),
        ...(activeAttachment
          ? {
              attachment: {
                name: activeAttachment.name,
                mimeType: activeAttachment.mimeType,
                data: activeAttachment.data,
                ...(activeAttachment.textContent
                  ? { textContent: activeAttachment.textContent }
                  : {}),
                ...(activeAttachment.sizeBytes ? { sizeBytes: activeAttachment.sizeBytes } : {}),
              },
            }
          : {}),
      };

      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'model',
        text: '',
        timestamp: Date.now(),
        actions: [],
        sources: [],
      };

      const targetThreadId = activeThread.id;
      const isFirstMessage = activeThread.messages.length === 0;
      const derivedTitle =
        textToSend.slice(0, 42) + (textToSend.length > 42 ? '…' : '') ||
        (activeAttachment ? activeAttachment.name.slice(0, 42) : 'Analysis');

      const historyPayload = [...activeThread.messages, userMessage].map((m) => ({
        role: m.role,
        text: m.text,
        ...(m.attachment?.data || m.attachment?.textContent
          ? {
              attachment: {
                name: m.attachment.name,
                mimeType: m.attachment.mimeType,
                ...(m.attachment.data ? { data: m.attachment.data } : {}),
                ...(m.attachment.textContent ? { textContent: m.attachment.textContent } : {}),
              },
            }
          : {}),
      }));

      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                title: isFirstMessage ? derivedTitle : t.title,
                updatedAt: Date.now(),
                messages: [...t.messages, userMessage, placeholderAssistant],
              }
            : t
        )
      );

      if (!overridePrompt && overrideAttachment === undefined) {
        setInput('');
        setAttachment(null);
      }

      setIsStreaming(true);
      speechPlayerRef.current?.stop();

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let accumulatedText = '';

      try {
        const response = await fetch('/api/jarvis/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: historyPayload,
            thinkingDepth,
            webSearchEnabled,
            workspaceContext: {
              currentTime: new Date().toLocaleString(),
              tasks: tasks.map((t) => ({
                id: t.id,
                title: t.title,
                priority: t.priority,
                completed: t.completed,
                dueLabel: t.dueLabel,
              })),
              notes: notes.map((n) => ({
                id: n.id,
                title: n.title,
                content: n.content,
              })),
              activeTimers: timers.map((tm) => ({
                label: tm.label,
                remainingSeconds: tm.remainingSeconds,
                running: tm.running,
              })),
              macros: macrosRef.current.map((m) => ({
                id: m.id,
                name: m.name,
                phrase: m.phrase,
                description: m.description,
              })),
              desktopConnected: desktopConnectedRef.current,
              inAppMouseEnabled: inAppMouseEnabledRef.current,
              menu: {
                title: menu.title,
                subtitle: menu.subtitle,
                theme: menu.theme,
                items: menu.items.map((it) => ({
                  name: it.name,
                  price: it.price,
                  category: it.category,
                })),
              },
            },
          }),
        });

        if (!response.ok || !response.body) {
          throw new Error(`Request failed (${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const updateAssistant = (updater: (msg: ChatMessage) => ChatMessage) => {
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    updatedAt: Date.now(),
                    messages: t.messages.map((m) =>
                      m.id === assistantMsgId ? updater(m) : m
                    ),
                  }
                : t
            )
          );
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            if (!rawEvent.trim()) continue;
            let eventName = 'message';
            let dataStr = '';
            for (const line of rawEvent.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.slice(5).trim();
              }
            }
            if (!dataStr) continue;

            try {
              const parsed = JSON.parse(dataStr) as Record<string, unknown>;
              if (eventName === 'delta' && typeof parsed.text === 'string') {
                accumulatedText += parsed.text;
                const snapshot = accumulatedText;
                updateAssistant((m) => ({ ...m, text: snapshot }));
              } else if (eventName === 'action') {
                const action = parsed as unknown as ToolActionRecord;
                applyToolAction(action);
                const foundImgs =
                  action.type === 'images_found' && Array.isArray(action.payload.images)
                    ? (action.payload.images as OnlineImageResult[])
                    : undefined;
                updateAssistant((m) => ({
                  ...m,
                  actions: [...(m.actions ?? []), action],
                  ...(foundImgs && foundImgs.length > 0 ? { images: foundImgs } : {}),
                }));
              } else if (eventName === 'sources' && Array.isArray(parsed.sources)) {
                const sources = parsed.sources as WebSource[];
                updateAssistant((m) => ({ ...m, sources }));
              } else if (eventName === 'error' && typeof parsed.message === 'string') {
                const errMsg = parsed.message;
                updateAssistant((m) => ({
                  ...m,
                  text: m.text || errMsg,
                  isError: true,
                }));
              }
            } catch {
              // Ignore malformed partial SSE frames
            }
          }
        }

        if (voiceReplyEnabled && accumulatedText.trim()) {
          void speakMessage(assistantMsgId, accumulatedText);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const msg =
            err instanceof Error
              ? err.message
              : 'Unable to reach Jarvis backend. Please try again.';
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id === assistantMsgId
                        ? { ...m, text: m.text || msg, isError: true }
                        : m
                    ),
                  }
                : t
            )
          );
        }
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    },
    [
      activeThread,
      applyToolAction,
      attachment,
      executeMacro,
      input,
      isStreaming,
      liveStatus,
      menu,
      notes,
      speakMessage,
      tasks,
      thinkingDepth,
      timers,
      voiceReplyEnabled,
      webSearchEnabled,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const stopGeneration = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const handleNewThread = () => {
    if (activeThread && activeThread.messages.length === 0) {
      textareaRef.current?.focus();
      setShowLeftDrawer(false);
      return;
    }
    const created = createEmptyThread();
    setThreads((prev) => [created, ...prev]);
    setActiveThreadId(created.id);
    setShowLeftDrawer(false);
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (id === activeThread?.id) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleQuickPrompt = (prompt: string) => {
    setShowLeftDrawer(false);
    void sendMessage(prompt);
  };

  const handleFileSelect = async (file: File) => {
    const res = await readAttachedFile(file);
    if (res.error) {
      setVoiceError(res.error);
      return;
    }
    if (res.attachment) {
      setVoiceError(null);
      setAttachment(res.attachment);
    }
  };

  const handleImportMenuFile = async (file: File) => {
    setStudioOpen(false);
    const res = await readAttachedFile(file);
    if (res.error) {
      setVoiceError(res.error);
      return;
    }
    if (res.attachment) {
      setVoiceError(null);
      void sendMessage(
        'Read this attached menu file, extract all dishes, drinks, prices, categories, and descriptions, and add them into my Menu Studio.',
        res.attachment
      );
    }
  };

  const handleExportWorkspace = () => {
    const cleanThreads = threads.map((t) => ({
      ...t,
      messages: t.messages.map((m) =>
        m.attachment
          ? {
              ...m,
              attachment: {
                name: m.attachment.name,
                mimeType: m.attachment.mimeType,
                data: '',
                ...(m.attachment.sizeBytes ? { sizeBytes: m.attachment.sizeBytes } : {}),
              },
            }
          : m
      ),
    }));
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      threads: cleanThreads,
      tasks,
      notes,
      menu,
      macros,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Exported workspace backup (.json)');
    window.setTimeout(() => setBackupNotice(null), 3500);
  };

  const handleImportWorkspace = async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Partial<{
        threads: ChatThread[];
        tasks: TaskItem[];
        notes: NoteItem[];
        menu: MenuDesign;
        macros: VoiceMacro[];
      }>;
      if (!parsed || typeof parsed !== 'object') {
        setBackupNotice('Invalid workspace backup file.');
        return;
      }
      let restoredParts = 0;
      if (Array.isArray(parsed.threads) && parsed.threads.length > 0) {
        setThreads(parsed.threads);
        setActiveThreadId(parsed.threads[0].id);
        restoredParts++;
      }
      if (Array.isArray(parsed.tasks)) {
        setTasks(parsed.tasks);
        restoredParts++;
      }
      if (Array.isArray(parsed.notes)) {
        setNotes(parsed.notes);
        restoredParts++;
      }
      if (parsed.menu && typeof parsed.menu === 'object' && Array.isArray(parsed.menu.items)) {
        setMenu(parsed.menu);
        restoredParts++;
      }
      if (Array.isArray(parsed.macros)) {
        setMacros(parsed.macros);
        restoredParts++;
      }
      setBackupNotice(
        restoredParts > 0
          ? 'Workspace restored from backup!'
          : 'No recognized workspace data found in file.'
      );
      window.setTimeout(() => setBackupNotice(null), 3500);
    } catch {
      setBackupNotice('Could not parse backup JSON file.');
      window.setTimeout(() => setBackupNotice(null), 3500);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleFileSelect(file);
          break;
        }
      }
    }
  };

  // Voice Input: Web Speech API with MediaRecorder + Gemini Transcribe fallback
  const toggleListening = async () => {
    setVoiceError(null);

    if (isListening) {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const recognition = new SpeechRec();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        const baseText = input.trim();

        recognition.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i++) {
            transcript += event.results[i][0].transcript;
          }
          setInput(baseText ? `${baseText} ${transcript}` : transcript);
        };

        recognition.onerror = () => {
          setIsListening(false);
        };

        recognition.onend = () => {
          setIsListening(false);
        };

        recognitionRef.current = recognition;
        recognition.start();
        setIsListening(true);
        return;
      } catch {
        // Fall through to MediaRecorder + Gemini transcribe
      }
    }

    // Fallback: record audio and transcribe via /api/jarvis/transcribe
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 500) return;

        setIsTranscribing(true);
        try {
          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64 = String(reader.result ?? '').split(',')[1] ?? '';
            const res = await fetch('/api/jarvis/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType }),
            });
            const data = (await res.json()) as { text?: string; error?: string };
            if (res.ok && data.text) {
              setInput((prev) => (prev.trim() ? `${prev.trim()} ${data.text}` : data.text!));
            } else if (data.error) {
              setVoiceError(data.error);
            }
            setIsTranscribing(false);
          };
          reader.readAsDataURL(blob);
        } catch {
          setIsTranscribing(false);
          setVoiceError('Could not transcribe audio.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      setVoiceError('Microphone access was denied or unavailable.');
      setIsListening(false);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  useEffect(() => {
    activeThreadIdRef.current = activeThread?.id ?? '';
  }, [activeThread?.id]);

  const applyToolActionRef = useRef(applyToolAction);
  useEffect(() => {
    applyToolActionRef.current = applyToolAction;
  }, [applyToolAction]);

  const appendLiveTranscript = useCallback(
    (role: 'user' | 'model', chunk: string) => {
      const targetThreadId = activeThreadIdRef.current;
      if (!targetThreadId || !chunk) return;

      if (role === 'user') {
        liveModelMsgIdRef.current = null;
        if (!liveUserMsgIdRef.current) {
          const newId = `live_u_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          liveUserMsgIdRef.current = newId;
          setThreads((prev) =>
            prev.map((t) => {
              if (t.id !== targetThreadId) return t;
              const isFirst = t.messages.length === 0;
              return {
                ...t,
                title: isFirst ? chunk.trim().slice(0, 42) || 'Voice Conversation' : t.title,
                updatedAt: Date.now(),
                messages: [
                  ...t.messages,
                  { id: newId, role: 'user', text: chunk, timestamp: Date.now() },
                ],
              };
            })
          );
        } else {
          const existingId = liveUserMsgIdRef.current;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    updatedAt: Date.now(),
                    messages: t.messages.map((m) =>
                      m.id === existingId ? { ...m, text: m.text + chunk } : m
                    ),
                  }
                : t
            )
          );
        }
      } else {
        liveUserMsgIdRef.current = null;
        if (!liveModelMsgIdRef.current) {
          const newId = `live_m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          liveModelMsgIdRef.current = newId;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    updatedAt: Date.now(),
                    messages: [
                      ...t.messages,
                      { id: newId, role: 'model', text: chunk, timestamp: Date.now(), actions: [] },
                    ],
                  }
                : t
            )
          );
        } else {
          const existingId = liveModelMsgIdRef.current;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    updatedAt: Date.now(),
                    messages: t.messages.map((m) =>
                      m.id === existingId ? { ...m, text: m.text + chunk } : m
                    ),
                  }
                : t
            )
          );
        }
      }
    },
    []
  );

  const toggleLiveVoice = async () => {
    setVoiceError(null);

    if (liveStatus !== 'off') {
      liveClientRef.current?.disconnect();
      liveClientRef.current = null;
      setLiveStatus('off');
      setLiveMicMuted(false);
      setLiveSpeaking(false);
      setMicLevel(0);
      liveUserMsgIdRef.current = null;
      liveModelMsgIdRef.current = null;
      return;
    }

    // Stop any existing dictation or unary TTS before starting full-duplex Live Voice
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }
    speechPlayerRef.current?.stop();

    setLiveStatus('connecting');
    setLiveMicMuted(false);

    const client = new LiveVoiceClient({
      onReady: () => {
        setLiveStatus('active');
      },
      onInputTranscript: (text) => {
        appendLiveTranscript('user', text);
      },
      onOutputTranscript: (text) => {
        appendLiveTranscript('model', text);
      },
      onTurnComplete: () => {
        liveUserMsgIdRef.current = null;
        liveModelMsgIdRef.current = null;
      },
      onAction: (rawAction) => {
        const action = rawAction as unknown as ToolActionRecord;
        applyToolActionRef.current(action);
        const foundImgs =
          action.type === 'images_found' && Array.isArray(action.payload.images)
            ? (action.payload.images as OnlineImageResult[])
            : undefined;
        const targetThreadId = activeThreadIdRef.current;
        if (!targetThreadId) return;
        if (!liveModelMsgIdRef.current) {
          const newId = `live_m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          liveModelMsgIdRef.current = newId;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    updatedAt: Date.now(),
                    messages: [
                      ...t.messages,
                      {
                        id: newId,
                        role: 'model',
                        text: '',
                        timestamp: Date.now(),
                        actions: [action],
                        ...(foundImgs && foundImgs.length > 0 ? { images: foundImgs } : {}),
                      },
                    ],
                  }
                : t
            )
          );
        } else {
          const existingId = liveModelMsgIdRef.current;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id === existingId
                        ? {
                            ...m,
                            actions: [...(m.actions ?? []), action],
                            ...(foundImgs && foundImgs.length > 0 ? { images: foundImgs } : {}),
                          }
                        : m
                    ),
                  }
                : t
            )
          );
        }
      },
      onSpeakingChange: (speaking) => {
        setLiveSpeaking(speaking);
      },
      onMicLevel: (level) => {
        setMicLevel(level);
      },
      onError: (message) => {
        setVoiceError(message);
        setLiveStatus('off');
        setLiveSpeaking(false);
        setMicLevel(0);
      },
      onClose: () => {
        setLiveStatus('off');
        setLiveMicMuted(false);
        setLiveSpeaking(false);
        setMicLevel(0);
        liveClientRef.current = null;
      },
    });

    liveClientRef.current = client;

    try {
      await client.connect(selectedVoice, {
        currentTime: new Date().toLocaleString(),
        tasks: tasks.map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          completed: t.completed,
          dueLabel: t.dueLabel,
        })),
        notes: notes.map((n) => ({
          id: n.id,
          title: n.title,
          content: n.content,
        })),
        activeTimers: timers.map((tm) => ({
          label: tm.label,
          remainingSeconds: tm.remainingSeconds,
          running: tm.running,
        })),
        macros: macrosRef.current.map((m) => ({
          id: m.id,
          name: m.name,
          phrase: m.phrase,
          description: m.description,
        })),
        desktopConnected: desktopConnectedRef.current,
        inAppMouseEnabled: inAppMouseEnabledRef.current,
        menu: {
          title: menu.title,
          subtitle: menu.subtitle,
          theme: menu.theme,
          items: menu.items.map((it) => ({
            name: it.name,
            price: it.price,
            category: it.category,
          })),
        },
      });
    } catch (err) {
      setLiveStatus('off');
      liveClientRef.current = null;
      setVoiceError(
        err instanceof Error
          ? err.message
          : 'Could not start microphone for Live Voice.'
      );
    }
  };

  const toggleLiveMute = () => {
    if (!liveClientRef.current) return;
    const next = !liveMicMuted;
    liveClientRef.current.isMuted = next;
    setLiveMicMuted(next);
  };

  const orbState: 'idle' | 'thinking' | 'speaking' =
    isStreaming || liveStatus === 'connecting'
      ? 'thinking'
      : speakingMessageId || liveSpeaking
        ? 'speaking'
        : 'idle';

  const openTasksCount = tasks.filter((t) => !t.completed).length;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#090D16] text-slate-100">
      {/* Top Bar Contract: Single-row workspace header */}
      <header className="h-14 shrink-0 px-4 lg:px-6 border-b border-slate-800/80 bg-[#0B101B] flex items-center justify-between gap-4">
        {/* Left Zone: Wordmark + Active Thread */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setShowLeftDrawer((v) => !v)}
            aria-label="Toggle conversations sidebar"
            className="lg:hidden p-2 -ml-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNewThread();
            }}
            className="font-display text-lg font-semibold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
          >
            Jarvis
          </a>

          <span className="hidden sm:inline text-slate-700" aria-hidden="true">
            /
          </span>
          <span className="hidden sm:inline text-sm text-slate-400 truncate max-w-[260px] md:max-w-[380px]">
            {activeThread?.title ?? 'New Conversation'}
          </span>
        </div>

        {/* Right Zone: Concise Single-Line Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {voiceReplyEnabled && (
            <select
              value={selectedVoice}
              onChange={(e) => setSelectedVoice(e.target.value as JarvisVoice)}
              aria-label="Jarvis voice"
              className="hidden sm:block px-2.5 py-1.5 text-xs bg-[#090D16] border border-slate-800 rounded-md text-slate-300 focus:outline-none focus:border-sky-500/60 cursor-pointer"
            >
              <option value="Charon">Voice: Charon</option>
              <option value="Fenrir">Voice: Fenrir</option>
              <option value="Kore">Voice: Kore</option>
              <option value="Puck">Voice: Puck</option>
              <option value="Zephyr">Voice: Zephyr</option>
            </select>
          )}

          <button
            type="button"
            onClick={() => void toggleLiveVoice()}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              liveStatus !== 'off'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-sky-500 hover:bg-sky-400 border-sky-500 text-slate-950 font-semibold'
            }`}
          >
            {liveStatus !== 'off' ? (
              <>
                <PhoneOff className="w-3.5 h-3.5" />
                <span>{liveStatus === 'connecting' ? 'Connecting…' : 'End Voice'}</span>
              </>
            ) : (
              <>
                <AudioLines className="w-3.5 h-3.5" />
                <span>Talk Live</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (voiceReplyEnabled) {
                speechPlayerRef.current?.stop();
              } else {
                speechPlayerRef.current?.unlock();
              }
              setVoiceReplyEnabled((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              voiceReplyEnabled
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-transparent border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100'
            }`}
          >
            {voiceReplyEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Voice Reply</span>
          </button>

          <button
            type="button"
            onClick={() => openStudio('menu')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-800 text-slate-200 hover:border-slate-700 hover:text-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Studio</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRightPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showRightPanel ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRight className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Workspace</span>
            {openTasksCount > 0 && (
              <span className="font-mono tabular-nums text-sky-400">({openTasksCount})</span>
            )}
          </button>
        </div>
      </header>

      {/* Main 3-Column Workspace */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Desktop Left Sidebar */}
        <div className="hidden lg:block h-full shrink-0">
          <WorkspaceSidebar
            threads={threads}
            activeThreadId={activeThread?.id ?? ''}
            activeTimers={timers}
            onSelectThread={(id) => setActiveThreadId(id)}
            onNewThread={handleNewThread}
            onDeleteThread={handleDeleteThread}
            onRunQuickPrompt={handleQuickPrompt}
            onOpenTimersTab={() => {
              setShowRightPanel(true);
              setContextTab('timers');
            }}
            onOpenStudio={openStudio}
            onExportWorkspace={handleExportWorkspace}
            onImportWorkspace={handleImportWorkspace}
            backupNotice={backupNotice}
          />
        </div>

        {/* Mobile Left Sidebar Drawer */}
        {showLeftDrawer && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setShowLeftDrawer(false)}
              aria-hidden="true"
            />
            <div className="relative z-50 h-full">
              <WorkspaceSidebar
                threads={threads}
                activeThreadId={activeThread?.id ?? ''}
                activeTimers={timers}
                onSelectThread={(id) => {
                  setActiveThreadId(id);
                  setShowLeftDrawer(false);
                }}
                onNewThread={handleNewThread}
                onDeleteThread={handleDeleteThread}
                onRunQuickPrompt={handleQuickPrompt}
                onOpenTimersTab={() => {
                  setShowLeftDrawer(false);
                  setShowRightPanel(true);
                  setContextTab('timers');
                }}
                onOpenStudio={(sec) => {
                  setShowLeftDrawer(false);
                  openStudio(sec);
                }}
                onExportWorkspace={handleExportWorkspace}
                onImportWorkspace={handleImportWorkspace}
                backupNotice={backupNotice}
              />
            </div>
          </div>
        )}

        {/* Center Chat Viewport */}
        <main
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              setIsDraggingFile(true);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) {
              setIsDraggingFile(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            const droppedFile = e.dataTransfer?.files?.[0];
            if (droppedFile) {
              void handleFileSelect(droppedFile);
            }
          }}
          className="flex-1 min-w-0 h-full flex flex-col bg-[#090D16] relative"
        >
          {isDraggingFile && (
            <div className="pointer-events-none absolute inset-4 z-30 rounded-2xl border-2 border-dashed border-sky-400 bg-[#090D16]/85 flex flex-col items-center justify-center gap-2 text-center">
              <FileText className="w-8 h-8 text-sky-400" />
              <div className="text-sm font-semibold text-slate-100">
                Drop image, PDF, CSV, TXT, or Markdown to attach
              </div>
              <div className="text-xs text-slate-400">
                Jarvis will read it directly or import items into Menu Studio
              </div>
            </div>
          )}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-10 py-6">
            {activeThread && activeThread.messages.length === 0 ? (
              /* Empty State Command Center */
              <div className="max-w-2xl mx-auto min-h-full flex flex-col justify-center py-6 space-y-8">
                <div className="flex flex-col items-center text-center space-y-4">
                  <JarvisOrb state={orbState} size="lg" />

                  <div className="space-y-2">
                    <div className="text-xs font-mono tabular-nums text-slate-400">
                      {now.toLocaleDateString([], {
                        weekday: 'long',
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      · {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                    <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-50 text-balance">
                      {getGreeting()}. How can I assist you?
                    </h1>
                    <p className="text-sm sm:text-base text-slate-400 max-w-lg mx-auto leading-relaxed">
                      Talk naturally hands-free, search the live web, analyze images, or let me manage your tasks, notes, and focus timers directly.
                    </p>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => void toggleLiveVoice()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
                    >
                      <AudioLines className="w-4 h-4" />
                      <span>
                        {liveStatus === 'connecting'
                          ? 'Connecting Live Voice…'
                          : liveStatus === 'active'
                            ? 'Live Voice Active'
                            : 'Start Natural Voice Conversation'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* 4 Practical Starter Workflows */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => handleQuickPrompt(item.prompt)}
                      className="text-left p-4 rounded-xl border border-slate-800/90 bg-[#0D1320] hover:bg-[#11192B] hover:border-slate-700 transition-colors cursor-pointer space-y-1"
                    >
                      <div className="text-sm font-semibold text-slate-100">{item.title}</div>
                      <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Conversation Messages Stream */
              <div className="max-w-3xl mx-auto space-y-6 pb-4">
                {activeThread?.messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const isLast = idx === activeThread.messages.length - 1;
                  const isGeneratingThis = isStreaming && isLast && !isUser;

                  return (
                    <article
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[92%] sm:max-w-[85%] rounded-xl px-4 py-3.5 ${
                          isUser
                            ? 'bg-[#131D31] border border-slate-700/70 text-slate-100'
                            : 'bg-[#0D1320] border border-slate-800/80 text-slate-200 w-full'
                        }`}
                      >
                        {/* Header Line: Unboxed Name + Timestamp */}
                        <div className="flex items-center justify-between gap-4 mb-2 text-xs text-slate-400">
                          <div className="flex items-center gap-2">
                            {!isUser && (
                              <JarvisOrb
                                state={
                                  isGeneratingThis
                                    ? 'thinking'
                                    : speakingMessageId === msg.id
                                      ? 'speaking'
                                      : 'idle'
                                }
                                size="sm"
                              />
                            )}
                            <span className="font-medium text-slate-300">
                              {isUser ? 'You' : 'Jarvis'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-500">
                              {new Date(msg.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>

                          {!isUser && msg.text && !isGeneratingThis && !msg.isError && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => speakMessage(msg.id, msg.text)}
                                disabled={ttsLoadingId === msg.id}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
                              >
                                {speakingMessageId === msg.id ? (
                                  <>
                                    <Square className="w-3 h-3 text-sky-400 fill-sky-400" />
                                    <span className="text-sky-300">Stop</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3.5 h-3.5" />
                                    <span>{ttsLoadingId === msg.id ? 'Loading…' : 'Speak'}</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyMessage(msg.id, msg.text)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
                              >
                                {copiedMsgId === msg.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    <span className="text-emerald-400">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Optional User Attachment */}
                        {msg.attachment && (
                          <div className="mb-2.5">
                            {isImageMime(msg.attachment.mimeType) && msg.attachment.data ? (
                              <img
                                src={`data:${msg.attachment.mimeType};base64,${msg.attachment.data}`}
                                alt={msg.attachment.name}
                                className="max-h-56 rounded-lg border border-slate-700/70 object-contain"
                              />
                            ) : (
                              <div className="inline-flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700/70">
                                <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-slate-200 truncate max-w-[260px]">
                                    {msg.attachment.name}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {getAttachmentKindLabel(
                                      msg.attachment.mimeType,
                                      msg.attachment.name
                                    )}
                                    {msg.attachment.sizeBytes
                                      ? ` · ${formatFileSize(msg.attachment.sizeBytes)}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Workspace Tool Action Confirmations */}
                        {msg.actions && msg.actions.length > 0 && (
                          <div className="mb-3 py-2 px-3 rounded-lg bg-[#090D16] border border-slate-800/90 space-y-2">
                            {msg.actions.map((act) => {
                              const cmd =
                                act.type === 'desktop_command'
                                  ? String(act.payload.cmd ?? '')
                                  : '';
                              const appLaunch =
                                cmd === 'open_app'
                                  ? resolveAppLaunchTarget(String(act.payload.appName ?? ''))
                                  : null;
                              const studioTarget: StudioSection | null =
                                act.type === 'menu_updated'
                                  ? 'menu'
                                  : act.type === 'images_found'
                                    ? 'images'
                                    : act.type === 'desktop_command' && cmd !== 'open_app'
                                      ? 'desktop'
                                      : null;
                              return (
                                <div
                                  key={act.id}
                                  className="flex items-center justify-between gap-2 flex-wrap text-xs text-emerald-400"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span className="text-slate-200 truncate">{act.summary}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                                    {appLaunch?.desktopUri && (
                                      <a
                                        href={appLaunch.desktopUri}
                                        className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 whitespace-nowrap"
                                      >
                                        Open {appLaunch.name} App
                                      </a>
                                    )}
                                    {appLaunch?.webUrl && (
                                      <a
                                        href={appLaunch.webUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 whitespace-nowrap"
                                      >
                                        <span>
                                          {appLaunch.desktopUri
                                            ? 'Open Web'
                                            : `Open ${appLaunch.name}`}
                                        </span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    )}
                                    {appLaunch?.altWebUrl && (
                                      <a
                                        href={appLaunch.altWebUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap"
                                      >
                                        <span>{appLaunch.altWebLabel ?? 'Web Alt'}</span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    )}
                                    {appLaunch?.builtinStudio && (
                                      <button
                                        type="button"
                                        onClick={() => openStudio(appLaunch.builtinStudio!)}
                                        className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 whitespace-nowrap cursor-pointer"
                                      >
                                        Open Studio Editor
                                      </button>
                                    )}
                                    {act.type === 'desktop_command' &&
                                      !desktopConnected &&
                                      (cmd === 'open_app' ||
                                        cmd === 'photoshop_jsx' ||
                                        act.summary.startsWith('Queued for PC:')) && (
                                        <button
                                          type="button"
                                          onClick={connectDesktopAgent}
                                          className="text-[11px] font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap cursor-pointer"
                                        >
                                          Connect PC
                                        </button>
                                      )}
                                    {(act.type === 'macro_created' ||
                                      act.type === 'macro_executed') && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setShowRightPanel(true);
                                          setContextTab('macros');
                                        }}
                                        className="text-[11px] font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
                                      >
                                        View Macros
                                      </button>
                                    )}
                                    {studioTarget && (
                                      <button
                                        type="button"
                                        onClick={() => openStudio(studioTarget)}
                                        className="text-[11px] font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap cursor-pointer"
                                      >
                                        Open Studio
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Message Body */}
                        {isUser ? (
                          <p className="text-[15px] leading-relaxed whitespace-pre-wrap text-slate-100">
                            {msg.text}
                          </p>
                        ) : msg.isError ? (
                          <div className="space-y-2.5">
                            <p className="text-sm text-rose-300 leading-relaxed">
                              {formatDisplayError(msg.text)}
                            </p>
                            {idx > 0 && activeThread.messages[idx - 1]?.role === 'user' && (
                              <button
                                type="button"
                                onClick={() => void sendMessage(activeThread.messages[idx - 1].text)}
                                disabled={isStreaming}
                                className="px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors cursor-pointer"
                              >
                                Retry
                              </button>
                            )}
                          </div>
                        ) : msg.text ? (
                          <MarkdownRenderer content={msg.text} />
                        ) : (
                          <div className="py-1 text-sm text-slate-400">Thinking…</div>
                        )}

                        {/* Inline Online Images Gallery */}
                        {msg.images && msg.images.length > 0 && (
                          <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-300">
                                Found Online Images ({msg.images.length})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setFoundImages(msg.images ?? []);
                                  openStudio('images');
                                }}
                                className="text-sky-400 hover:text-sky-300 cursor-pointer"
                              >
                                View all in Studio
                              </button>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                              {msg.images.slice(0, 6).map((img) => {
                                const broken = brokenInlineImages[img.id];
                                return (
                                  <div
                                    key={img.id}
                                    className="rounded-lg border border-slate-800 bg-[#090D16] overflow-hidden flex flex-col"
                                  >
                                    <div className="aspect-[4/3] bg-slate-900 flex items-center justify-center overflow-hidden">
                                      {!broken ? (
                                        <img
                                          src={img.thumbUrl}
                                          alt={img.title}
                                          referrerPolicy="no-referrer"
                                          onError={() =>
                                            setBrokenInlineImages((prev) => ({
                                              ...prev,
                                              [img.id]: true,
                                            }))
                                          }
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <ImageIcon className="w-5 h-5 text-slate-600" />
                                      )}
                                    </div>
                                    <div className="p-2 space-y-1.5">
                                      <p className="text-[11px] text-slate-300 truncate">
                                        {img.title}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setMenu((prev) => ({
                                            ...prev,
                                            heroImageUrl: img.fullUrl,
                                          }));
                                          openStudio('menu');
                                        }}
                                        className="w-full py-1 px-2 rounded bg-sky-500/15 border border-sky-500/30 hover:bg-sky-500/25 text-sky-300 text-[11px] font-medium cursor-pointer"
                                      >
                                        Use in Menu
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Verified Web Search Sources */}
                        {msg.sources && msg.sources.length > 0 && (
                          <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-1.5">
                            <div className="text-xs font-medium text-slate-400">Sources</div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                              {msg.sources.map((src) => (
                                <a
                                  key={src.uri}
                                  href={src.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 transition-colors max-w-[260px] truncate"
                                >
                                  <span className="truncate">{src.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Bottom Command Composer */}
          <div className="shrink-0 px-4 sm:px-6 lg:px-10 pb-4 pt-2 border-t border-slate-800/60 bg-[#090D16]">
            <div className="max-w-3xl mx-auto">
              {liveStatus !== 'off' && (
                <div className="mb-2.5 px-4 py-2.5 rounded-xl bg-[#0D1320] border border-sky-500/40 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <JarvisOrb
                      state={
                        liveStatus === 'connecting'
                          ? 'thinking'
                          : liveSpeaking
                            ? 'speaking'
                            : 'idle'
                      }
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {liveStatus === 'connecting'
                          ? 'Connecting voice session…'
                          : liveMicMuted
                            ? 'Microphone muted'
                            : liveSpeaking
                              ? 'Jarvis is speaking — speak anytime to interrupt'
                              : 'Listening — speak naturally'}
                      </div>
                      {/* Real AnalyserNode microphone energy bars */}
                      <div className="mt-1 flex items-center gap-1 h-2" aria-hidden="true">
                        {[0.25, 0.45, 0.7, 0.9, 0.7, 0.45, 0.25].map((weight, i) => {
                          const barScale = liveMicMuted
                            ? 0.2
                            : Math.max(0.2, Math.min(1, micLevel * weight * 1.8));
                          return (
                            <span
                              key={i}
                              className="w-1 h-full rounded-full bg-sky-400 transition-transform duration-75"
                              style={{ transform: `scaleY(${barScale})` }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={toggleLiveMute}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                        liveMicMuted
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {liveMicMuted ? (
                        <>
                          <MicOff className="w-3.5 h-3.5" />
                          <span>Unmute</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" />
                          <span>Mute</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleLiveVoice()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      <span>End</span>
                    </button>
                  </div>
                </div>
              )}

              {voiceError && (
                <div className="mb-2 px-3 py-1.5 rounded-md bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 flex items-center justify-between">
                  <span>{voiceError}</span>
                  <button
                    type="button"
                    onClick={() => setVoiceError(null)}
                    className="p-0.5 text-rose-300 hover:text-rose-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-slate-800 bg-[#0D1320] focus-within:border-sky-500/60 transition-colors">
                {attachment && (
                  <div className="px-3.5 pt-3 flex items-center gap-3">
                    {isImageMime(attachment.mimeType) && attachment.previewUrl ? (
                      <div className="relative inline-block">
                        <img
                          src={attachment.previewUrl}
                          alt={attachment.name}
                          className="h-14 w-14 object-cover rounded-md border border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => setAttachment(null)}
                          aria-label="Remove attachment"
                          className="absolute -top-1.5 -right-1.5 p-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="relative inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#090D16] border border-slate-700">
                        <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="text-xs text-slate-200 max-w-[200px] truncate">
                          {attachment.name}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {getAttachmentKindLabel(attachment.mimeType, attachment.name)}
                          {attachment.sizeBytes ? ` · ${formatFileSize(attachment.sizeBytes)}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAttachment(null)}
                          aria-label="Remove attachment"
                          className="ml-1 p-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    {isImageMime(attachment.mimeType) && (
                      <span className="text-xs text-slate-400 truncate max-w-[240px]">
                        {attachment.name}
                      </span>
                    )}
                  </div>
                )}

                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  rows={1}
                  placeholder={
                    isListening
                      ? 'Listening… speak now'
                      : isTranscribing
                        ? 'Transcribing audio…'
                        : 'Ask Jarvis anything, open Spotify/Photoshop, attach a PDF/CSV, or run a macro…'
                  }
                  className="w-full px-4 pt-3.5 pb-2 bg-transparent text-[15px] text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none max-h-[180px]"
                />

                <div className="px-3 pb-2.5 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf,.csv,.tsv,.txt,.md,.json,application/pdf,text/csv,text/plain,text/markdown,application/json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileSelect(file);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Attach image, PDF, CSV, or text file"
                      title="Attach image, PDF, CSV, or text file"
                      className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={toggleListening}
                      disabled={isTranscribing}
                      aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                      title={isListening ? 'Stop voice input' : 'Voice dictation'}
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        isListening
                          ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                      }`}
                    >
                      {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>

                    <span className="h-4 w-px bg-slate-800 mx-1" aria-hidden="true" />

                    {/* Thinking Depth Segmented Toggle */}
                    <div className="flex items-center p-0.5 rounded-md bg-[#090D16] border border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => setThinkingDepth('fast')}
                        className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                          thinkingDepth === 'fast'
                            ? 'bg-slate-800 text-slate-100 font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Fast
                      </button>
                      <button
                        type="button"
                        onClick={() => setThinkingDepth('deep')}
                        className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                          thinkingDepth === 'deep'
                            ? 'bg-slate-800 text-slate-100 font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Deep
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setWebSearchEnabled((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors whitespace-nowrap cursor-pointer ${
                        webSearchEnabled
                          ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                          : 'bg-transparent border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Web Search</span>
                    </button>
                  </div>

                  <div>
                    {isStreaming ? (
                      <button
                        type="button"
                        onClick={stopGeneration}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void sendMessage()}
                        disabled={!input.trim() && !attachment}
                        aria-label="Send message"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-600 text-slate-950 transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* Desktop & Tablet Right Context Panel */}
        {showRightPanel && (
          <>
            <div className="hidden md:block h-full shrink-0">
              <ContextPanel
                activeTab={contextTab}
                onTabChange={setContextTab}
                tasks={tasks}
                onAddTask={addTask}
                onToggleTask={toggleTask}
                onDeleteTask={deleteTask}
                notes={notes}
                onAddNote={addNote}
                onUpdateNote={updateNote}
                onDeleteNote={deleteNote}
                timers={timers}
                onStartTimer={startTimer}
                onToggleTimer={toggleTimer}
                onResetTimer={resetTimer}
                onDeleteTimer={deleteTimer}
                macros={macros}
                onAddMacro={addMacro}
                onRunMacro={runMacroById}
                onDeleteMacro={deleteMacro}
                menu={menu}
                foundImagesCount={foundImages.length}
                desktopConnected={desktopConnected}
                inAppMouseEnabled={inAppMouseEnabled}
                onToggleInAppMouse={toggleInAppMouse}
                onOpenStudio={openStudio}
                onConnectDesktop={connectDesktopAgent}
                onDisconnectDesktop={disconnectDesktopAgent}
              />
            </div>

            {/* Mobile Right Overlay Drawer */}
            <div className="md:hidden fixed inset-0 z-40 flex justify-end">
              <div
                className="fixed inset-0 bg-black/60"
                onClick={() => setShowRightPanel(false)}
                aria-hidden="true"
              />
              <div className="relative z-50 h-full">
                <ContextPanel
                  activeTab={contextTab}
                  onTabChange={setContextTab}
                  tasks={tasks}
                  onAddTask={addTask}
                  onToggleTask={toggleTask}
                  onDeleteTask={deleteTask}
                  notes={notes}
                  onAddNote={addNote}
                  onUpdateNote={updateNote}
                  onDeleteNote={deleteNote}
                  timers={timers}
                  onStartTimer={startTimer}
                  onToggleTimer={toggleTimer}
                  onResetTimer={resetTimer}
                  onDeleteTimer={deleteTimer}
                  macros={macros}
                  onAddMacro={addMacro}
                  onRunMacro={runMacroById}
                  onDeleteMacro={deleteMacro}
                  menu={menu}
                  foundImagesCount={foundImages.length}
                  desktopConnected={desktopConnected}
                  inAppMouseEnabled={inAppMouseEnabled}
                  onToggleInAppMouse={toggleInAppMouse}
                  onOpenStudio={(sec) => {
                    setShowRightPanel(false);
                    openStudio(sec);
                  }}
                  onConnectDesktop={connectDesktopAgent}
                  onDisconnectDesktop={disconnectDesktopAgent}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Menu Studio, Online Images & Mouse Manager Modal */}
      <StudioModal
        open={studioOpen}
        initialSection={studioSection}
        onClose={() => setStudioOpen(false)}
        menu={menu}
        onUpdateMenu={setMenu}
        foundImages={foundImages}
        onSetFoundImages={setFoundImages}
        desktopConnected={desktopConnected}
        desktopInfo={desktopInfo}
        desktopCommands={desktopCommands}
        inAppMouseEnabled={inAppMouseEnabled}
        cursorPos={cursorPos}
        onToggleInAppMouse={toggleInAppMouse}
        onConnectDesktop={connectDesktopAgent}
        onDisconnectDesktop={disconnectDesktopAgent}
        onSendDesktopCmd={(cmd) => sendDesktopCommand(cmd)}
        onImportMenuFile={handleImportMenuFile}
      />

      {/* Zero-Download Browser Mouse Manager Pointer */}
      <JarvisCursorOverlay
        visible={inAppMouseEnabled && cursorPos !== null}
        x={cursorPos?.x ?? 0}
        y={cursorPos?.y ?? 0}
        clicking={cursorClicking}
        label={cursorActionLabel}
      />
    </div>
  );
}
