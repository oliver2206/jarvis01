export type TaskPriority = 'high' | 'normal' | 'low';

export interface TaskItem {
  id: string;
  title: string;
  priority: TaskPriority;
  dueLabel?: string;
  completed: boolean;
  createdAt: number;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

export interface TimerItem {
  id: string;
  label: string;
  durationSeconds: number;
  remainingSeconds: number;
  running: boolean;
  createdAt: number;
}

export interface WebSource {
  title: string;
  uri: string;
}

export interface OnlineImageResult {
  id: string;
  title: string;
  thumbUrl: string;
  fullUrl: string;
  width?: number;
  height?: number;
  sourcePageUrl?: string;
}

export type MenuTheme = 'dark-slate' | 'warm-bistro' | 'clean-paper' | 'forest-gold';

export interface MenuItem {
  id: string;
  name: string;
  price: string;
  category: string;
  description: string;
}

export interface MenuDesign {
  title: string;
  subtitle: string;
  theme: MenuTheme;
  heroImageUrl?: string;
  brightness: number; // 50..150
  contrast: number; // 50..150
  saturation: number; // 0..200
  items: MenuItem[];
}

export type DesktopCmdType =
  | 'move'
  | 'click'
  | 'double_click'
  | 'right_click'
  | 'scroll'
  | 'type'
  | 'hotkey'
  | 'open_app'
  | 'photoshop_jsx';

export interface DesktopCommand {
  id: string;
  cmd: DesktopCmdType;
  label: string;
  target?: string;
  x?: number;
  y?: number;
  amount?: number;
  text?: string;
  keys?: string[];
  appName?: string;
  jsxCode?: string;
  executionMode?: 'browser' | 'pc';
  status: 'queued' | 'sent' | 'executed' | 'error';
  detail?: string;
  createdAt: number;
}

export type MacroStepType = 'task' | 'timer' | 'note' | 'mouse' | 'prompt';

export interface MacroStep {
  id: string;
  type: MacroStepType;
  label: string;
  taskTitle?: string;
  taskPriority?: TaskPriority;
  timerLabel?: string;
  timerMinutes?: number;
  noteTitle?: string;
  noteContent?: string;
  mouseCmd?: DesktopCmdType;
  mouseTarget?: string;
  promptText?: string;
}

export interface VoiceMacro {
  id: string;
  name: string;
  phrase: string;
  description: string;
  steps: MacroStep[];
  createdAt: number;
}

export interface ToolActionRecord {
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
}

export interface MessageAttachment {
  name: string;
  mimeType: string;
  data: string; // base64 without data URL prefix (for images & PDFs)
  textContent?: string; // extracted text for CSV / TXT / MD / JSON documents
  sizeBytes?: number;
  previewUrl?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  attachment?: {
    name: string;
    mimeType: string;
    data: string;
    textContent?: string;
    sizeBytes?: number;
  };
  actions?: ToolActionRecord[];
  sources?: WebSource[];
  images?: OnlineImageResult[];
  isError?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export type ThinkingDepth = 'fast' | 'deep';
export type JarvisVoice = 'Charon' | 'Fenrir' | 'Kore' | 'Puck' | 'Zephyr';
