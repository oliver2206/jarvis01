import { useState } from 'react';
import {
  CheckSquare,
  Square,
  Plus,
  Trash2,
  Play,
  Pause,
  RotateCcw,
  FileText,
  Clock,
  Check,
  Copy,
  Layers,
  Image as ImageIcon,
  Monitor,
  MousePointer2,
  ArrowUpRight,
  Zap,
} from 'lucide-react';
import type {
  MacroStep,
  MenuDesign,
  NoteItem,
  TaskItem,
  TaskPriority,
  TimerItem,
  VoiceMacro,
} from '../types';
import type { StudioSection } from './StudioModal';

export type ContextTab = 'tasks' | 'notes' | 'timers' | 'macros' | 'studio';

interface ContextPanelProps {
  activeTab: ContextTab;
  onTabChange: (tab: ContextTab) => void;
  tasks: TaskItem[];
  onAddTask: (title: string, priority: TaskPriority, dueLabel?: string) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  notes: NoteItem[];
  onAddNote: (title: string, content: string) => void;
  onUpdateNote: (id: string, title: string, content: string) => void;
  onDeleteNote: (id: string) => void;
  timers: TimerItem[];
  onStartTimer: (label: string, durationSeconds: number) => void;
  onToggleTimer: (id: string) => void;
  onResetTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  macros: VoiceMacro[];
  onAddMacro: (macro: Omit<VoiceMacro, 'id' | 'createdAt'>) => void;
  onRunMacro: (id: string) => void;
  onDeleteMacro: (id: string) => void;
  menu: MenuDesign;
  foundImagesCount: number;
  desktopConnected: boolean;
  inAppMouseEnabled: boolean;
  onOpenStudio: (section: StudioSection) => void;
  onToggleInAppMouse: () => void;
  onConnectDesktop: () => void;
  onDisconnectDesktop: () => void;
}

function formatTimerClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ContextPanel({
  activeTab,
  onTabChange,
  tasks,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  notes,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  timers,
  onStartTimer,
  onToggleTimer,
  onResetTimer,
  onDeleteTimer,
  macros,
  onAddMacro,
  onRunMacro,
  onDeleteMacro,
  menu,
  foundImagesCount,
  desktopConnected,
  inAppMouseEnabled,
  onOpenStudio,
  onToggleInAppMouse,
  onConnectDesktop,
  onDisconnectDesktop,
}: ContextPanelProps) {
  // Task form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('normal');
  const [taskFilter, setTaskFilter] = useState<'open' | 'done' | 'all'>('open');

  // Note form state
  const [creatingNote, setCreatingNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);

  // Timer form state
  const [timerLabel, setTimerLabel] = useState('');
  const [timerMinutes, setTimerMinutes] = useState('15');

  // Macro form state
  const [creatingMacro, setCreatingMacro] = useState(false);
  const [macroName, setMacroName] = useState('');
  const [macroPhrase, setMacroPhrase] = useState('');
  const [macroTaskTitle, setMacroTaskTitle] = useState('');
  const [macroTimerMins, setMacroTimerMins] = useState('');
  const [macroMouseTarget, setMacroMouseTarget] = useState('');
  const [macroPrompt, setMacroPrompt] = useState('');

  const openCount = tasks.filter((t) => !t.completed).length;
  const doneCount = tasks.filter((t) => t.completed).length;

  const visibleTasks = tasks.filter((t) => {
    if (taskFilter === 'open') return !t.completed;
    if (taskFilter === 'done') return t.completed;
    return true;
  });

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    onAddTask(taskTitle.trim(), taskPriority);
    setTaskTitle('');
    setTaskPriority('normal');
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() && !noteContent.trim()) return;
    if (editingNoteId) {
      onUpdateNote(editingNoteId, noteTitle.trim() || 'Untitled Note', noteContent.trim());
      setEditingNoteId(null);
    } else {
      onAddNote(noteTitle.trim() || 'Untitled Note', noteContent.trim());
    }
    setNoteTitle('');
    setNoteContent('');
    setCreatingNote(false);
  };

  const handleCopyNote = async (note: NoteItem) => {
    try {
      await navigator.clipboard.writeText(`${note.title}\n\n${note.content}`);
      setCopiedNoteId(note.id);
      setTimeout(() => setCopiedNoteId(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleTimerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(1, Math.min(1440, Number(timerMinutes) || 15));
    onStartTimer(timerLabel.trim() || `${mins}m Timer`, Math.round(mins * 60));
    setTimerLabel('');
  };

  const handleMacroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = macroName.trim();
    const phrase = (macroPhrase.trim() || name).toLowerCase();
    if (!name || !phrase) return;

    const steps: MacroStep[] = [];
    if (macroTaskTitle.trim()) {
      steps.push({
        id: `mstep_${Date.now()}_t`,
        type: 'task',
        label: `Add task: ${macroTaskTitle.trim()}`,
        taskTitle: macroTaskTitle.trim(),
        taskPriority: 'high',
      });
    }
    const mins = Number(macroTimerMins);
    if (mins > 0) {
      const clamped = Math.max(1, Math.min(1440, Math.round(mins)));
      steps.push({
        id: `mstep_${Date.now()}_tm`,
        type: 'timer',
        label: `Start ${clamped}m timer`,
        timerLabel: name,
        timerMinutes: clamped,
      });
    }
    if (macroMouseTarget) {
      steps.push({
        id: `mstep_${Date.now()}_m`,
        type: 'mouse',
        label: `Click ${macroMouseTarget}`,
        mouseCmd: 'click',
        mouseTarget: macroMouseTarget,
      });
    }
    if (macroPrompt.trim()) {
      steps.push({
        id: `mstep_${Date.now()}_p`,
        type: 'prompt',
        label: 'Ask Jarvis',
        promptText: macroPrompt.trim(),
      });
    }
    if (steps.length === 0) return;

    onAddMacro({
      name,
      phrase,
      description: steps.map((s) => s.label).join(' · '),
      steps,
    });
    setMacroName('');
    setMacroPhrase('');
    setMacroTaskTitle('');
    setMacroTimerMins('');
    setMacroMouseTarget('');
    setMacroPrompt('');
    setCreatingMacro(false);
  };

  return (
    <aside className="w-[368px] h-full flex flex-col bg-[#0D1320] border-l border-slate-800/80">
      {/* Segmented Navigation Tabs */}
      <div className="p-3 border-b border-slate-800/80">
        <div className="grid grid-cols-5 gap-1 p-1 bg-[#090D16] rounded-lg border border-slate-800/70">
          <button
            type="button"
            onClick={() => onTabChange('tasks')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'tasks'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <CheckSquare className="w-3 h-3 shrink-0" />
            <span>Tasks</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('notes')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'notes'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-3 h-3 shrink-0" />
            <span>Notes</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('timers')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'timers'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock className="w-3 h-3 shrink-0" />
            <span>Timers</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('macros')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'macros'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-3 h-3 shrink-0" />
            <span>Macros</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('studio')}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'studio'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3 h-3 shrink-0" />
            <span>Studio</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'tasks' && (
          <div className="space-y-4">
            <form onSubmit={handleTaskSubmit} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Add a task..."
                  aria-label="New task title"
                  className="flex-1 min-w-0 px-3 py-2 text-sm bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Add
                </button>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1">
                  {(['normal', 'high', 'low'] as TaskPriority[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setTaskPriority(p)}
                      className={`px-2 py-1 rounded text-xs capitalize transition-colors cursor-pointer ${
                        taskPriority === p
                          ? 'bg-slate-800 text-slate-100 font-medium'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-slate-500">
                  <button
                    type="button"
                    onClick={() => setTaskFilter('open')}
                    className={`cursor-pointer ${taskFilter === 'open' ? 'text-sky-400 font-medium' : 'hover:text-slate-300'}`}
                  >
                    Open ({openCount})
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setTaskFilter('done')}
                    className={`cursor-pointer ${taskFilter === 'done' ? 'text-sky-400 font-medium' : 'hover:text-slate-300'}`}
                  >
                    Done ({doneCount})
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setTaskFilter('all')}
                    className={`cursor-pointer ${taskFilter === 'all' ? 'text-sky-400 font-medium' : 'hover:text-slate-300'}`}
                  >
                    All
                  </button>
                </div>
              </div>
            </form>

            {visibleTasks.length === 0 ? (
              <div className="py-10 text-center space-y-2 border-t border-slate-800/70">
                <p className="text-sm text-slate-300 font-medium">
                  {taskFilter === 'done' ? 'No completed tasks yet' : 'No tasks in your queue'}
                </p>
                <p className="text-xs text-slate-500 max-w-[240px] mx-auto leading-relaxed">
                  Add a task above, or tell Jarvis in chat to schedule reminders and to-dos for you.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-800/70 border-t border-slate-800/70">
                {visibleTasks.map((task) => (
                  <li
                    key={task.id}
                    className="group py-2.5 flex items-start gap-2.5 min-h-[42px]"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      aria-label={task.completed ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
                      className="mt-0.5 text-slate-400 hover:text-sky-400 transition-colors shrink-0 cursor-pointer"
                    >
                      {task.completed ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm leading-snug ${
                          task.completed ? 'line-through text-slate-500' : 'text-slate-100'
                        }`}
                      >
                        {task.title}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                        <span
                          className={
                            task.priority === 'high' && !task.completed
                              ? 'text-amber-400 font-medium'
                              : ''
                          }
                        >
                          {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority
                        </span>
                        {task.dueLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{task.dueLabel}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteTask(task.id)}
                      aria-label={`Delete ${task.title}`}
                      className="p-1 text-slate-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === 'notes' && (
          <div className="space-y-4">
            {!creatingNote && !editingNoteId ? (
              <button
                type="button"
                onClick={() => {
                  setCreatingNote(true);
                  setNoteTitle('');
                  setNoteContent('');
                }}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md border border-slate-800 hover:border-slate-700 bg-[#090D16] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Note</span>
              </button>
            ) : (
              <form
                onSubmit={handleNoteSubmit}
                className="p-3 rounded-lg border border-slate-800 bg-[#090D16] space-y-2.5"
              >
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title"
                  className="w-full px-2.5 py-1.5 text-sm font-medium bg-transparent border-b border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                />
                <textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write your note..."
                  rows={4}
                  className="w-full px-2.5 py-1.5 text-sm bg-transparent text-slate-200 placeholder:text-slate-500 focus:outline-none resize-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingNote(false);
                      setEditingNoteId(null);
                    }}
                    className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium rounded bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {notes.length === 0 && !creatingNote ? (
              <div className="py-10 text-center space-y-2 border-t border-slate-800/70">
                <p className="text-sm text-slate-300 font-medium">No saved notes</p>
                <p className="text-xs text-slate-500 max-w-[240px] mx-auto leading-relaxed">
                  Save drafts, meeting summaries, or ask Jarvis to save research directly into your Notes pad.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70 border-t border-slate-800/70">
                {notes.map((note) => (
                  <div key={note.id} className="py-3 space-y-1.5 group">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(note.id);
                          setNoteTitle(note.title);
                          setNoteContent(note.content);
                          setCreatingNote(false);
                        }}
                        className="text-left text-sm font-medium text-slate-100 hover:text-sky-300 transition-colors cursor-pointer"
                      >
                        {note.title}
                      </button>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyNote(note)}
                          aria-label={`Copy ${note.title}`}
                          className="p-1 text-slate-500 hover:text-slate-200 cursor-pointer"
                        >
                          {copiedNoteId === note.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note.id)}
                          aria-label={`Delete ${note.title}`}
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed whitespace-pre-wrap line-clamp-4">
                      {note.content}
                    </p>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      Updated {new Date(note.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'timers' && (
          <div className="space-y-4">
            <form onSubmit={handleTimerSubmit} className="space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={timerLabel}
                  onChange={(e) => setTimerLabel(e.target.value)}
                  placeholder="Timer label (e.g. Deep Focus)"
                  className="flex-1 min-w-0 px-3 py-2 text-sm bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                />
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(e.target.value)}
                  aria-label="Duration in minutes"
                  className="w-16 px-2 py-2 text-sm font-mono tabular-nums text-center bg-[#090D16] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-sky-500/70"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {[5, 15, 25, 45].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onStartTimer(`${m}m Focus`, m * 60)}
                      className="px-2 py-1 text-xs font-mono tabular-nums rounded bg-slate-800/70 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
                    >
                      {m}m
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Start Timer
                </button>
              </div>
            </form>

            {timers.length === 0 ? (
              <div className="py-10 text-center space-y-2 border-t border-slate-800/70">
                <p className="text-sm text-slate-300 font-medium">No active timers</p>
                <p className="text-xs text-slate-500 max-w-[240px] mx-auto leading-relaxed">
                  Start a focus preset above, or ask Jarvis to set a timer for anything.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70 border-t border-slate-800/70">
                {timers.map((timer) => {
                  const pct =
                    timer.durationSeconds > 0
                      ? Math.max(0, Math.min(100, (timer.remainingSeconds / timer.durationSeconds) * 100))
                      : 0;
                  const finished = timer.remainingSeconds === 0;
                  return (
                    <div key={timer.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {timer.label}
                        </span>
                        <span
                          className={`font-mono tabular-nums text-lg font-semibold ${
                            finished
                              ? 'text-emerald-400'
                              : timer.running
                                ? 'text-amber-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {formatTimerClock(timer.remainingSeconds)}
                        </span>
                      </div>

                      <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            finished ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500">
                          {finished ? 'Completed' : timer.running ? 'Running' : 'Paused'}
                        </span>
                        <div className="flex items-center gap-1">
                          {!finished && (
                            <button
                              type="button"
                              onClick={() => onToggleTimer(timer.id)}
                              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
                              aria-label={timer.running ? 'Pause timer' : 'Resume timer'}
                            >
                              {timer.running ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onResetTimer(timer.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                            aria-label="Reset timer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTimer(timer.id)}
                            className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition-colors cursor-pointer"
                            aria-label="Remove timer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'macros' && (
          <div className="space-y-4">
            {!creatingMacro ? (
              <button
                type="button"
                onClick={() => setCreatingMacro(true)}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md border border-slate-800 hover:border-slate-700 bg-[#090D16] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Voice Macro</span>
              </button>
            ) : (
              <form
                onSubmit={handleMacroSubmit}
                className="p-3 rounded-lg border border-slate-800 bg-[#090D16] space-y-2.5"
              >
                <input
                  type="text"
                  value={macroName}
                  onChange={(e) => setMacroName(e.target.value)}
                  placeholder="Macro name (e.g. Study Sprint)"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0D1320] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                />
                <input
                  type="text"
                  value={macroPhrase}
                  onChange={(e) => setMacroPhrase(e.target.value)}
                  placeholder="Voice trigger phrase (e.g. start study sprint)"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0D1320] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={macroTaskTitle}
                    onChange={(e) => setMacroTaskTitle(e.target.value)}
                    placeholder="Add task (optional)"
                    className="px-2.5 py-1.5 text-xs bg-[#0D1320] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={macroTimerMins}
                    onChange={(e) => setMacroTimerMins(e.target.value)}
                    placeholder="Timer mins (opt)"
                    className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0D1320] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <select
                  value={macroMouseTarget}
                  onChange={(e) => setMacroMouseTarget(e.target.value)}
                  aria-label="Mouse click target"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0D1320] border border-slate-800 rounded text-slate-300 focus:outline-none"
                >
                  <option value="">Mouse click target (optional)</option>
                  <option value="Timers">Click Timers tab</option>
                  <option value="Tasks">Click Tasks tab</option>
                  <option value="Notes">Click Notes tab</option>
                  <option value="Studio">Click Studio button</option>
                  <option value="composer">Focus Chat Input</option>
                </select>
                <input
                  type="text"
                  value={macroPrompt}
                  onChange={(e) => setMacroPrompt(e.target.value)}
                  placeholder="Jarvis command/prompt (optional)"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0D1320] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreatingMacro(false)}
                    className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium rounded bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                  >
                    Save Macro
                  </button>
                </div>
              </form>
            )}

            {macros.length === 0 ? (
              <div className="py-8 text-center space-y-2 border-t border-slate-800/70">
                <p className="text-sm text-slate-300 font-medium">No voice macros saved</p>
                <p className="text-xs text-slate-500 max-w-[250px] mx-auto leading-relaxed">
                  Create one-phrase routines that launch timers, add tasks, click tabs, or run Jarvis prompts together.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-800/80 border-t border-slate-800/80">
                {macros.map((macro) => (
                  <li key={macro.id} className="py-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-100 truncate">
                          {macro.name}
                        </div>
                        <div className="text-[11px] font-mono text-sky-400 truncate">
                          Say: &ldquo;{macro.phrase}&rdquo;
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRunMacro(macro.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Run</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMacro(macro.id)}
                          aria-label={`Delete ${macro.name}`}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800/70 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {macro.description}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === 'studio' && (
          <div className="space-y-4">
            {/* Menu & Photo Editor Summary */}
            <div className="p-3.5 rounded-lg border border-slate-800 bg-[#090D16] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  <span>Menu & Photo Editor</span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  {menu.items.length} items
                </span>
              </div>
              <div className="text-xs text-slate-300 font-medium truncate">{menu.title}</div>
              <div className="text-[11px] text-slate-500">
                Theme: {menu.theme}
                {menu.heroImageUrl ? ' · Hero photo set' : ''}
              </div>
              <button
                type="button"
                onClick={() => onOpenStudio('menu')}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
              >
                <span>Open Menu Editor & .jsx</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Online Image Finder Summary */}
            <div className="p-3.5 rounded-lg border border-slate-800 bg-[#090D16] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
                  <span>Online Image Finder</span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  {foundImagesCount} loaded
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Search real photos online, download them, or apply one straight onto your menu canvas.
              </p>
              <button
                type="button"
                onClick={() => onOpenStudio('images')}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md border border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-100 text-xs font-medium transition-colors cursor-pointer"
              >
                <span>Browse Online Images</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Mouse Manager (Zero Download) & Optional PC Bridge */}
            <div className="p-3.5 rounded-lg border border-slate-800 bg-[#090D16] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <MousePointer2 className="w-3.5 h-3.5 text-sky-400" />
                  <span>Mouse Manager</span>
                </div>
                <span
                  className={`text-[11px] font-mono ${
                    desktopConnected
                      ? 'text-emerald-400'
                      : inAppMouseEnabled
                        ? 'text-sky-400'
                        : 'text-slate-500'
                  }`}
                >
                  {desktopConnected
                    ? 'PC Connected'
                    : inAppMouseEnabled
                      ? 'Browser Active'
                      : 'Paused'}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Control Jarvis&apos;s cursor, click tabs/buttons, scroll, and type by voice or text with no download — or connect your PC for desktop apps.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenStudio('desktop')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  <span>Open Mouse Manager</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onToggleInAppMouse}
                  className="py-2 px-2.5 rounded-md border border-slate-800 text-slate-300 hover:text-slate-100 text-xs cursor-pointer"
                >
                  {inAppMouseEnabled ? 'Pause' : 'Enable'}
                </button>
              </div>
              <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-800/70">
                <span className="inline-flex items-center gap-1">
                  <Monitor className="w-3 h-3" />
                  <span>PC Bridge</span>
                </span>
                {desktopConnected ? (
                  <button
                    type="button"
                    onClick={onDisconnectDesktop}
                    className="text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onConnectDesktop}
                    className="text-sky-400 hover:text-sky-300 cursor-pointer"
                  >
                    Connect PC
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
