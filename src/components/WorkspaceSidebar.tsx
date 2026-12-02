import { useRef, useState } from 'react';
import {
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Clock,
  Sparkles,
  Layers,
  Download,
  Upload,
} from 'lucide-react';
import type { ChatThread, TimerItem } from '../types';
import type { StudioSection } from './StudioModal';

interface WorkspaceSidebarProps {
  threads: ChatThread[];
  activeThreadId: string;
  activeTimers: TimerItem[];
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  onRunQuickPrompt: (prompt: string) => void;
  onOpenTimersTab: () => void;
  onOpenStudio: (section: StudioSection) => void;
  onExportWorkspace: () => void;
  onImportWorkspace: (file: File) => void;
  backupNotice?: string | null;
}

const QUICK_WORKFLOWS = [
  {
    label: 'Daily Briefing',
    prompt: 'Give me a concise briefing of my open tasks, saved notes, and suggest a prioritized plan for today.',
  },
  {
    label: 'Edit Menu & Find Photos',
    prompt: 'Find me online images of iced coffee and update my Menu Studio title to Artisan Cafe with Iced Latte for $5.50.',
  },
  {
    label: '25m Focus Session',
    prompt: 'Start a 25 minute Deep Focus timer and ask me what my single priority goal is for this session.',
  },
  {
    label: 'Research Current News',
    prompt: 'Search the web for the top 3 major technology and AI announcements from this week and summarize each in two sentences.',
  },
];

function formatCompactTime(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatSeconds(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function WorkspaceSidebar({
  threads,
  activeThreadId,
  activeTimers,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRunQuickPrompt,
  onOpenTimersTab,
  onOpenStudio,
  onExportWorkspace,
  onImportWorkspace,
  backupNotice,
}: WorkspaceSidebarProps) {
  const [search, setSearch] = useState('');
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const filteredThreads = threads.filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      t.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  });

  const runningTimers = activeTimers.filter((t) => t.running || t.remainingSeconds > 0);

  return (
    <aside className="w-[268px] h-full flex flex-col bg-[#0D1320] border-r border-slate-800/80 select-none">
      {/* New Thread Action */}
      <div className="p-4 border-b border-slate-800/70 space-y-3">
        <button
          type="button"
          onClick={onNewThread}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <Plus className="w-4 h-4" />
          <span>New Thread</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#090D16] border border-slate-800 rounded-md text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
          />
        </div>
      </div>

      {/* Conversations List */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        <div>
          <div className="px-2 pb-2 flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Conversations</span>
            <span className="font-mono tabular-nums text-slate-500">{filteredThreads.length}</span>
          </div>

          {filteredThreads.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-500">No matching conversations.</p>
          ) : (
            <ul className="space-y-1">
              {filteredThreads.map((thread) => {
                const isActive = thread.id === activeThreadId;
                return (
                  <li key={thread.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => onSelectThread(thread.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-800/90 text-slate-50'
                          : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium truncate pr-5">{thread.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatCompactTime(thread.updatedAt)} · {thread.messages.length} msg
                        </div>
                      </div>
                    </button>
                    {threads.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteThread(thread.id);
                        }}
                        aria-label={`Delete ${thread.title}`}
                        className="absolute right-1.5 p-1.5 rounded text-slate-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Quick Workflows */}
        <div className="pt-3 border-t border-slate-800/70">
          <div className="px-2 pb-2 flex items-center gap-1.5 text-xs font-medium text-slate-400">
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>Quick Commands</span>
          </div>
          <div className="space-y-1">
            {QUICK_WORKFLOWS.map((wf) => (
              <button
                key={wf.label}
                type="button"
                onClick={() => onRunQuickPrompt(wf.prompt)}
                className="w-full text-left px-2.5 py-2 rounded-md text-[13px] text-slate-300 hover:text-slate-50 hover:bg-slate-800/50 transition-colors cursor-pointer truncate"
              >
                {wf.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onOpenStudio('menu')}
            className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-800 bg-[#090D16] hover:border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Open Menu & PC Studio</span>
          </button>
        </div>
      </div>

      {/* Active Timers Footer Strip (real active timers only) */}
      {runningTimers.length > 0 && (
        <div className="p-3 border-t border-slate-800/80 bg-[#0A0F1A]">
          <button
            type="button"
            onClick={onOpenTimersTab}
            className="w-full text-left space-y-1.5 cursor-pointer group"
          >
            <div className="flex items-center justify-between text-xs font-medium text-amber-400">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>Active Timers</span>
              </span>
              <span className="text-[11px] text-slate-400 group-hover:text-slate-200">Manage</span>
            </div>
            {runningTimers.slice(0, 2).map((timer) => (
              <div
                key={timer.id}
                className="flex items-center justify-between text-xs text-slate-200"
              >
                <span className="truncate pr-2">{timer.label}</span>
                <span className="font-mono tabular-nums text-amber-300">
                  {formatSeconds(timer.remainingSeconds)}
                </span>
              </div>
            ))}
          </button>
        </div>
      )}

      {/* Portable Workspace Backup (JSON Export / Import) */}
      <div className="p-3 border-t border-slate-800/80 bg-[#0B101B] space-y-1.5">
        <input
          ref={backupInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportWorkspace(file);
            e.target.value = '';
          }}
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onExportWorkspace}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-800 bg-[#090D16] hover:border-slate-700 text-[11px] text-slate-300 hover:text-slate-100 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>Export Data</span>
          </button>
          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-800 bg-[#090D16] hover:border-slate-700 text-[11px] text-slate-300 hover:text-slate-100 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            <span>Restore</span>
          </button>
        </div>
        {backupNotice && (
          <div className="text-[11px] text-sky-400 text-center truncate">{backupNotice}</div>
        )}
      </div>
    </aside>
  );
}
