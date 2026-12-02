import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Image as ImageIcon,
  Layers,
  Monitor,
  MousePointer2,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DesktopCmdType,
  DesktopCommand,
  MenuDesign,
  MenuItem,
  MenuTheme,
  OnlineImageResult,
} from '../types';
import { QUICK_LAUNCH_APPS } from '../utils/appLauncher';
import { PYTHON_DESKTOP_AGENT_CODE } from '../utils/desktopAgentScript';
import { generatePhotoshopMenuJsx } from '../utils/photoshopJsx';

export type StudioSection = 'menu' | 'images' | 'desktop';

interface StudioModalProps {
  open: boolean;
  initialSection: StudioSection;
  onClose: () => void;
  menu: MenuDesign;
  onUpdateMenu: (updater: (prev: MenuDesign) => MenuDesign) => void;
  foundImages: OnlineImageResult[];
  onSetFoundImages: (images: OnlineImageResult[]) => void;
  desktopConnected: boolean;
  desktopInfo: string | null;
  desktopCommands: DesktopCommand[];
  inAppMouseEnabled: boolean;
  cursorPos: { x: number; y: number } | null;
  onToggleInAppMouse: () => void;
  onConnectDesktop: () => void;
  onDisconnectDesktop: () => void;
  onSendDesktopCmd: (cmd: Omit<DesktopCommand, 'id' | 'status' | 'createdAt'>) => void;
  onImportMenuFile?: (file: File) => void;
}

const THEME_PALETTES: Record<
  MenuTheme,
  { label: string; bg: string; card: string; text: string; muted: string; accent: string }
> = {
  'dark-slate': {
    label: 'Dark Slate',
    bg: '#0D1320',
    card: '#131C2E',
    text: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#38BDF8',
  },
  'warm-bistro': {
    label: 'Warm Bistro',
    bg: '#1C1612',
    card: '#271F1A',
    text: '#FAF3E8',
    muted: '#C2B2A0',
    accent: '#F59E0B',
  },
  'clean-paper': {
    label: 'Clean Paper',
    bg: '#F8F7F4',
    card: '#EFECE6',
    text: '#18181B',
    muted: '#64748B',
    accent: '#B45309',
  },
  'forest-gold': {
    label: 'Forest Gold',
    bg: '#101E18',
    card: '#162920',
    text: '#F4F6F0',
    muted: '#A3B8AC',
    accent: '#EAB308',
  },
};

function downloadTextFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function StudioModal({
  open,
  initialSection,
  onClose,
  menu,
  onUpdateMenu,
  foundImages,
  onSetFoundImages,
  desktopConnected,
  desktopInfo,
  desktopCommands,
  inAppMouseEnabled,
  cursorPos,
  onToggleInAppMouse,
  onConnectDesktop,
  onDisconnectDesktop,
  onSendDesktopCmd,
  onImportMenuFile,
}: StudioModalProps) {
  const [section, setSection] = useState<StudioSection>(initialSection);
  const menuFileInputRef = useRef<HTMLInputElement | null>(null);

  // Menu new item form
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemCategory, setItemCategory] = useState('Mains');
  const [itemDesc, setItemDesc] = useState('');

  // Image search state
  const [imageQuery, setImageQuery] = useState('');
  const [searchingImages, setSearchingImages] = useState(false);
  const [imageSearchError, setImageSearchError] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Desktop quick command state
  const [mouseX, setMouseX] = useState('600');
  const [mouseY, setMouseY] = useState('400');
  const [typeText, setTypeText] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedJsx, setCopiedJsx] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [open, initialSection]);

  // Render live Menu Canvas whenever menu changes
  useEffect(() => {
    if (!open || section !== 'menu') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 800;
    const H = 1100;
    const palette = THEME_PALETTES[menu.theme] ?? THEME_PALETTES['dark-slate'];

    const drawMenu = (heroImg?: HTMLImageElement) => {
      ctx.save();
      ctx.filter = 'none';
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle outer hairline border
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 28, W - 56, H - 56);
      ctx.globalAlpha = 1;

      let cursorY = 82;

      // Title & Subtitle
      ctx.fillStyle = palette.text;
      ctx.textAlign = 'center';
      ctx.font = '700 42px Outfit, system-ui, sans-serif';
      ctx.fillText(menu.title || 'Menu', W / 2, cursorY, W - 112);

      cursorY += 34;
      ctx.fillStyle = palette.accent;
      ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(menu.subtitle || 'Curated Selection', W / 2, cursorY, W - 112);

      cursorY += 28;

      // Hero image if selected
      if (heroImg && heroImg.complete && heroImg.naturalWidth > 0) {
        const imgX = 56;
        const imgW = W - 112;
        const imgH = 220;

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(imgX, cursorY, imgW, imgH, 12);
        ctx.clip();

        ctx.filter = `brightness(${menu.brightness}%) contrast(${menu.contrast}%) saturate(${menu.saturation}%)`;
        const scale = Math.max(imgW / heroImg.naturalWidth, imgH / heroImg.naturalHeight);
        const drawW = heroImg.naturalWidth * scale;
        const drawH = heroImg.naturalHeight * scale;
        const offsetX = imgX + (imgW - drawW) / 2;
        const offsetY = cursorY + (imgH - drawH) / 2;
        ctx.drawImage(heroImg, offsetX, offsetY, drawW, drawH);
        ctx.restore();

        cursorY += imgH + 34;
      } else {
        // Subtle divider line
        ctx.strokeStyle = palette.muted;
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.moveTo(140, cursorY + 6);
        ctx.lineTo(W - 140, cursorY + 6);
        ctx.stroke();
        ctx.globalAlpha = 1;
        cursorY += 34;
      }

      // Items grouped neatly
      const maxItems = Math.min(menu.items.length, 10);
      for (let i = 0; i < maxItems; i++) {
        const item = menu.items[i];
        if (cursorY > H - 90) break;

        // Subtle item backing
        ctx.fillStyle = palette.card;
        ctx.beginPath();
        ctx.roundRect(56, cursorY, W - 112, item.description ? 72 : 52, 8);
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.fillStyle = palette.accent;
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText((item.category || 'Item').toUpperCase(), 74, cursorY + 20);

        ctx.fillStyle = palette.text;
        ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(item.name, 74, cursorY + 42, W - 260);

        ctx.textAlign = 'right';
        ctx.fillStyle = palette.accent;
        ctx.font = '600 20px "JetBrains Mono", monospace';
        ctx.fillText(item.price, W - 74, cursorY + 42);

        if (item.description) {
          ctx.textAlign = 'left';
          ctx.fillStyle = palette.muted;
          ctx.font = '400 13px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.fillText(item.description, 74, cursorY + 61, W - 160);
        }

        cursorY += (item.description ? 72 : 52) + 12;
      }

      ctx.restore();
    };

    if (menu.heroImageUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => drawMenu(img);
      img.onerror = () => drawMenu();
      const proxied = menu.heroImageUrl.startsWith('data:')
        ? menu.heroImageUrl
        : `/api/jarvis/image-proxy?url=${encodeURIComponent(menu.heroImageUrl)}`;
      img.src = proxied;
    } else {
      drawMenu();
    }
  }, [open, section, menu]);

  if (!open) return null;

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim() || !itemPrice.trim()) return;
    const newItem: MenuItem = {
      id: `mi_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: itemName.trim(),
      price: itemPrice.trim(),
      category: itemCategory.trim() || 'Mains',
      description: itemDesc.trim(),
    };
    onUpdateMenu((prev) => ({ ...prev, items: [...prev.items, newItem] }));
    setItemName('');
    setItemPrice('');
    setItemDesc('');
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(menu.title || 'menu').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.png`;
      a.click();
    } catch {
      // Fallback if canvas cannot be exported
    }
  };

  const handleExportJsx = () => {
    const jsx = generatePhotoshopMenuJsx(menu);
    downloadTextFile('jarvis_menu_photoshop.jsx', jsx, 'text/javascript');
  };

  const handleCopyJsx = async () => {
    const jsx = generatePhotoshopMenuJsx(menu);
    try {
      await navigator.clipboard.writeText(jsx);
      setCopiedJsx(true);
      setTimeout(() => setCopiedJsx(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleRunInDesktopPhotoshop = () => {
    const jsx = generatePhotoshopMenuJsx(menu);
    onSendDesktopCmd({
      cmd: 'photoshop_jsx',
      label: `Open "${menu.title}" layout in Adobe Photoshop`,
      jsxCode: jsx,
    });
  };

  const handleImageSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageQuery.trim()) return;
    setSearchingImages(true);
    setImageSearchError(null);
    try {
      const res = await fetch(
        `/api/jarvis/images?q=${encodeURIComponent(imageQuery.trim())}&limit=8`
      );
      const data = (await res.json()) as {
        images?: OnlineImageResult[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Image search failed');
      }
      onSetFoundImages(data.images ?? []);
    } catch (err) {
      setImageSearchError(err instanceof Error ? err.message : 'Could not search images.');
    } finally {
      setSearchingImages(false);
    }
  };

  const handleCopyInstallCmd = async () => {
    try {
      await navigator.clipboard.writeText(
        'pip install pyautogui websockets && python jarvis_desktop_agent.py'
      );
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Ignore
    }
  };

  const triggerMouseAction = (cmd: DesktopCmdType, label: string, extra?: Partial<DesktopCommand>) => {
    onSendDesktopCmd({ cmd, label, ...extra });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75">
      <div className="w-full max-w-6xl h-[90vh] rounded-xl border border-slate-800 bg-[#0B101B] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="font-display text-base font-semibold text-slate-50 whitespace-nowrap">
              Jarvis Studio
            </span>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090D16] border border-slate-800">
              <button
                type="button"
                onClick={() => setSection('menu')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  section === 'menu'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Menu & Photo Editor</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('images')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  section === 'images'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Online Images ({foundImages.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('desktop')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  section === 'desktop'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" />
                <span>Mouse Manager</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close studio"
            className="p-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Body */}
        <div className="flex-1 min-h-0 overflow-hidden">
          {section === 'menu' && (
            <div className="h-full grid grid-cols-1 lg:grid-cols-12">
              {/* Left Editor Controls */}
              <div className="lg:col-span-6 h-full overflow-y-auto p-5 border-b lg:border-b-0 lg:border-r border-slate-800 space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">Menu Layout & Theme</h3>
                    {onImportMenuFile && (
                      <>
                        <input
                          ref={menuFileInputRef}
                          type="file"
                          accept=".pdf,.csv,.tsv,.txt,.md,image/*,application/pdf,text/csv,text/plain"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) onImportMenuFile(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => menuFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-700 bg-[#090D16] hover:border-sky-500/50 text-xs text-sky-300 cursor-pointer whitespace-nowrap"
                        >
                          <FileUp className="w-3.5 h-3.5" />
                          <span>Read PDF / CSV Menu</span>
                        </button>
                      </>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Title</label>
                      <input
                        type="text"
                        value={menu.title}
                        onChange={(e) =>
                          onUpdateMenu((p) => ({ ...p, title: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm bg-[#090D16] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-sky-500/60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={menu.subtitle}
                        onChange={(e) =>
                          onUpdateMenu((p) => ({ ...p, subtitle: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm bg-[#090D16] border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:border-sky-500/60"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">Theme</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(Object.keys(THEME_PALETTES) as MenuTheme[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => onUpdateMenu((p) => ({ ...p, theme: key }))}
                          className={`px-3 py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                            menu.theme === key
                              ? 'border-sky-500 bg-sky-500/15 text-sky-200'
                              : 'border-slate-800 bg-[#090D16] text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {THEME_PALETTES[key].label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Photo & Adjustments */}
                <div className="pt-4 border-t border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-100">Hero Photo & Adjustments</h3>
                    <button
                      type="button"
                      onClick={() => setSection('images')}
                      className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      Browse Online Images
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={menu.heroImageUrl ?? ''}
                      onChange={(e) =>
                        onUpdateMenu((p) => ({ ...p, heroImageUrl: e.target.value || undefined }))
                      }
                      placeholder="Paste image URL or select from Online Images..."
                      className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#090D16] border border-slate-800 rounded-md text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                    />
                    {menu.heroImageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMenu((p) => ({ ...p, heroImageUrl: undefined }))
                        }
                        className="px-3 py-2 rounded-md border border-slate-800 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="flex justify-between text-slate-400 mb-1">
                        <span>Brightness</span>
                        <span className="font-mono tabular-nums">{menu.brightness}%</span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={150}
                        value={menu.brightness}
                        onChange={(e) =>
                          onUpdateMenu((p) => ({ ...p, brightness: Number(e.target.value) }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400 mb-1">
                        <span>Contrast</span>
                        <span className="font-mono tabular-nums">{menu.contrast}%</span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={150}
                        value={menu.contrast}
                        onChange={(e) =>
                          onUpdateMenu((p) => ({ ...p, contrast: Number(e.target.value) }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400 mb-1">
                        <span>Saturation</span>
                        <span className="font-mono tabular-nums">{menu.saturation}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        value={menu.saturation}
                        onChange={(e) =>
                          onUpdateMenu((p) => ({ ...p, saturation: Number(e.target.value) }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </div>
                  </div>
                </div>

                {/* Menu Items Editor */}
                <div className="pt-4 border-t border-slate-800 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Menu Items ({menu.items.length})
                  </h3>

                  <form onSubmit={handleAddItem} className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder="Dish / Drink name"
                      className="col-span-5 px-2.5 py-2 text-xs bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                    />
                    <input
                      type="text"
                      value={itemPrice}
                      onChange={(e) => setItemPrice(e.target.value)}
                      placeholder="Price ($14)"
                      className="col-span-3 px-2.5 py-2 text-xs font-mono bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                    />
                    <input
                      type="text"
                      value={itemCategory}
                      onChange={(e) => setItemCategory(e.target.value)}
                      placeholder="Category"
                      className="col-span-4 px-2.5 py-2 text-xs bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                    />
                    <input
                      type="text"
                      value={itemDesc}
                      onChange={(e) => setItemDesc(e.target.value)}
                      placeholder="Short description (optional)"
                      className="col-span-9 px-2.5 py-2 text-xs bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                    />
                    <button
                      type="submit"
                      className="col-span-3 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </form>

                  <ul className="divide-y divide-slate-800/80 border-t border-slate-800/80">
                    {menu.items.map((item) => (
                      <li key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm">
                            <span className="font-medium text-slate-100">{item.name}</span>
                            <span className="text-slate-600">·</span>
                            <span className="font-mono tabular-nums text-sky-400">
                              {item.price}
                            </span>
                            <span className="text-slate-600">·</span>
                            <span className="text-xs text-slate-500">{item.category}</span>
                          </div>
                          {item.description && (
                            <p className="text-xs text-slate-400 mt-0.5">{item.description}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMenu((p) => ({
                              ...p,
                              items: p.items.filter((x) => x.id !== item.id),
                            }))
                          }
                          aria-label={`Remove ${item.name}`}
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Right Live Canvas Preview & Photoshop Export */}
              <div className="lg:col-span-6 h-full flex flex-col bg-[#070A12] p-5 overflow-y-auto">
                <div className="flex-1 flex items-center justify-center min-h-[380px]">
                  <canvas
                    ref={canvasRef}
                    width={800}
                    height={1100}
                    className="max-h-[64vh] w-auto rounded-lg border border-slate-800 shadow-lg"
                  />
                </div>

                <div className="mt-4 pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadPng}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PNG</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJsx}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-100 text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Export Photoshop .jsx</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyJsx}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-800 text-slate-300 hover:text-slate-100 text-xs cursor-pointer whitespace-nowrap"
                    >
                      {copiedJsx ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedJsx ? 'Copied JSX' : 'Copy JSX'}</span>
                    </button>
                  </div>

                  {desktopConnected && (
                    <button
                      type="button"
                      onClick={handleRunInDesktopPhotoshop}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Open in Desktop Photoshop</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {section === 'images' && (
            <div className="h-full flex flex-col p-5 overflow-y-auto space-y-5">
              <form onSubmit={handleImageSearch} className="flex gap-2 max-w-2xl">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={imageQuery}
                    onChange={(e) => setImageQuery(e.target.value)}
                    placeholder="Search online images (e.g. iced latte, pasta, burger, restaurant)..."
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#090D16] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searchingImages}
                  className="px-4 py-2.5 rounded-md bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 text-slate-950 text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  {searchingImages ? 'Searching…' : 'Search Images'}
                </button>
              </form>

              {imageSearchError && (
                <p className="text-xs text-rose-400">{imageSearchError}</p>
              )}

              {foundImages.length === 0 ? (
                <div className="py-16 text-center space-y-2 border border-dashed border-slate-800 rounded-xl">
                  <p className="text-sm font-medium text-slate-200">No online images loaded yet</p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Search above, or tell Jarvis in chat or voice: &ldquo;Find me online images of iced coffee and pasta.&rdquo;
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {foundImages.map((img) => {
                    const isBroken = brokenImages[img.id];
                    return (
                      <div
                        key={img.id}
                        className="rounded-lg border border-slate-800 bg-[#090D16] overflow-hidden flex flex-col"
                      >
                        <div className="aspect-[4/3] bg-slate-900 relative overflow-hidden flex items-center justify-center">
                          {!isBroken ? (
                            <img
                              src={img.thumbUrl}
                              alt={img.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenImages((prev) => ({ ...prev, [img.id]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="p-3 text-center space-y-1">
                              <ImageIcon className="w-6 h-6 text-slate-600 mx-auto" />
                              <p className="text-xs text-slate-400 line-clamp-2">{img.title}</p>
                            </div>
                          )}
                        </div>
                        <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                          <p className="text-xs font-medium text-slate-200 line-clamp-2">
                            {img.title}
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateMenu((p) => ({ ...p, heroImageUrl: img.fullUrl }));
                                setSection('menu');
                              }}
                              className="flex-1 py-1.5 px-2.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Use in Menu
                            </button>
                            <a
                              href={`/api/jarvis/image-proxy?url=${encodeURIComponent(img.fullUrl)}`}
                              download={`${img.title.slice(0, 30).replace(/[^a-z0-9]+/gi, '_')}.jpg`}
                              className="p-1.5 rounded border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700"
                              aria-label={`Download ${img.title}`}
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {section === 'desktop' && (
            <div className="h-full overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Browser Mouse Manager (No Download) + Optional PC Bridge */}
              <div className="lg:col-span-6 space-y-5">
                {/* Zero-Download In-Browser Mouse Manager */}
                <div className="p-4 rounded-xl border border-sky-500/30 bg-[#090D16] space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <MousePointer2 className="w-4 h-4 text-sky-400" />
                        <h3 className="text-sm font-semibold text-slate-100">
                          Browser Mouse Manager (No Download)
                        </h3>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {inAppMouseEnabled
                          ? `Active · Jarvis glides, clicks UI controls, scrolls, and types inside this app${
                              cursorPos ? ` · Cursor at (${cursorPos.x}, ${cursorPos.y})` : ''
                            }`
                          : 'Paused · Turn on to let Jarvis control the cursor inside this workspace.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleInAppMouse}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                        inAppMouseEnabled
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {inAppMouseEnabled ? 'Active' : 'Enable'}
                    </button>
                  </div>

                  {/* Interactive Virtual Trackpad */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Interactive Trackpad (click anywhere to steer cursor)</span>
                      <span className="font-mono tabular-nums">
                        {cursorPos ? `${cursorPos.x}, ${cursorPos.y}` : 'Ready'}
                      </span>
                    </div>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Virtual mouse trackpad"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
                        const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
                        const targetX = Math.round(normX * window.innerWidth);
                        const targetY = Math.round(normY * window.innerHeight);
                        setMouseX(String(targetX));
                        setMouseY(String(targetY));
                        triggerMouseAction('move', `Move cursor to (${targetX}, ${targetY})`, {
                          x: targetX,
                          y: targetY,
                        });
                      }}
                      className="h-32 w-full rounded-lg border border-slate-800 bg-[#0D1320] relative overflow-hidden cursor-crosshair select-none flex items-center justify-center"
                    >
                      <div
                        className="absolute inset-0 opacity-20 pointer-events-none"
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, #334155 1px, transparent 1px), linear-gradient(to bottom, #334155 1px, transparent 1px)',
                          backgroundSize: '24px 24px',
                        }}
                      />
                      {cursorPos && (
                        <div
                          className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-sky-400 ring-4 ring-sky-400/20 pointer-events-none transition-all duration-150"
                          style={{
                            left: `${Math.min(
                              96,
                              Math.max(4, (cursorPos.x / Math.max(1, window.innerWidth)) * 100)
                            )}%`,
                            top: `${Math.min(
                              94,
                              Math.max(6, (cursorPos.y / Math.max(1, window.innerHeight)) * 100)
                            )}%`,
                          }}
                        />
                      )}
                      <span className="text-[11px] font-mono text-slate-500 pointer-events-none">
                        Click pad or speak commands like &ldquo;Move mouse to 500, 300&rdquo;
                      </span>
                    </div>
                  </div>

                  {/* Quick Voice/Click Target Actions */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-slate-400">Quick UI Targets (zero download)</div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'Click Tasks', target: 'Tasks' },
                        { label: 'Click Notes', target: 'Notes' },
                        { label: 'Click Timers', target: 'Timers' },
                        { label: 'Focus Chat Input', target: 'composer' },
                        { label: 'Click Talk Live', target: 'Talk Live' },
                      ].map((t) => (
                        <button
                          key={t.target}
                          type="button"
                          data-mouse-ignore="true"
                          onClick={() =>
                            triggerMouseAction('click', t.label, { target: t.target })
                          }
                          className="px-2.5 py-1 rounded bg-[#0D1320] border border-slate-800 hover:border-sky-500/50 text-xs text-slate-200 cursor-pointer"
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Direct Coordinate & Type Controls */}
                  <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        value={mouseX}
                        onChange={(e) => setMouseX(e.target.value)}
                        aria-label="X coordinate"
                        className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0D1320] border border-slate-800 rounded text-slate-100"
                      />
                      <input
                        type="number"
                        value={mouseY}
                        onChange={(e) => setMouseY(e.target.value)}
                        aria-label="Y coordinate"
                        className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0D1320] border border-slate-800 rounded text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          triggerMouseAction('move', `Move mouse to (${mouseX}, ${mouseY})`, {
                            x: Number(mouseX),
                            y: Number(mouseY),
                          })
                        }
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
                      >
                        Move
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerMouseAction('click', `Click at (${mouseX}, ${mouseY})`, {
                            x: Number(mouseX),
                            y: Number(mouseY),
                          })
                        }
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
                      >
                        Click
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerMouseAction('double_click', `Double-click at (${mouseX}, ${mouseY})`, {
                            x: Number(mouseX),
                            y: Number(mouseY),
                          })
                        }
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
                      >
                        Double Click
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerMouseAction('scroll', 'Scroll down', { amount: -360 })
                        }
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
                      >
                        Scroll Down
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerMouseAction('scroll', 'Scroll up', { amount: 360 })
                        }
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
                      >
                        Scroll Up
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={typeText}
                        onChange={(e) => setTypeText(e.target.value)}
                        placeholder="Type text into active input..."
                        className="flex-1 px-3 py-1.5 text-xs bg-[#0D1320] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!typeText.trim()) return;
                          triggerMouseAction('type', `Type "${typeText}"`, { text: typeText });
                          setTypeText('');
                        }}
                        className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
                      >
                        Type
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick App Launcher (Spotify, Photoshop, Discord, VS Code, etc.) */}
                <div className="p-4 rounded-xl border border-slate-800 bg-[#090D16] space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Quick App Launcher
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Launch supported apps directly via desktop protocol/web links or auto-launch on your PC when the PC Bridge is connected.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {QUICK_LAUNCH_APPS.map((app) => {
                      const href = app.desktopUri || app.webUrl;
                      if (desktopConnected || !href) {
                        return (
                          <button
                            key={app.key}
                            type="button"
                            onClick={() =>
                              triggerMouseAction('open_app', `Open ${app.name}`, {
                                appName: app.pcAppName,
                              })
                            }
                            className="inline-flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-800 bg-[#0D1320] hover:border-sky-500/50 text-xs text-slate-200 cursor-pointer"
                          >
                            <span className="truncate">{app.name}</span>
                            <ExternalLink className="w-3 h-3 text-sky-400 shrink-0" />
                          </button>
                        );
                      }
                      return (
                        <a
                          key={app.key}
                          href={href}
                          target={app.desktopUri ? undefined : '_blank'}
                          rel={app.desktopUri ? undefined : 'noopener noreferrer'}
                          className="inline-flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-800 bg-[#0D1320] hover:border-sky-500/50 text-xs text-slate-200"
                        >
                          <span className="truncate">{app.name}</span>
                          <ExternalLink className="w-3 h-3 text-sky-400 shrink-0" />
                        </a>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Local PC Bridge for Desktop Photoshop & Outside-Browser Apps */}
                <div className="p-4 rounded-xl border border-slate-800 bg-[#090D16] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Monitor className="w-4 h-4 text-slate-400" />
                        <h3 className="text-sm font-semibold text-slate-100">
                          Optional Full PC & Photoshop Bridge
                        </h3>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {desktopConnected
                          ? `Connected (${desktopInfo ?? 'ws://127.0.0.1:8765'})`
                          : 'Only needed if you want Jarvis to control Windows/Mac apps outside your browser (like desktop Photoshop).'}
                      </p>
                    </div>
                    {desktopConnected ? (
                      <button
                        type="button"
                        onClick={onDisconnectDesktop}
                        className="px-3 py-1.5 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        Disconnect
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onConnectDesktop}
                        className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        Connect Local PC
                      </button>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-800/80 space-y-2 text-xs text-slate-400">
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0D1320] border border-slate-800 font-mono text-[11px] text-sky-300">
                      <span className="truncate">
                        pip install pyautogui websockets && python jarvis_desktop_agent.py
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyInstallCmd}
                        className="text-slate-400 hover:text-slate-100 shrink-0 cursor-pointer"
                        aria-label="Copy install command"
                      >
                        {copiedCmd ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            'jarvis_desktop_agent.py',
                            PYTHON_DESKTOP_AGENT_CODE,
                            'text/x-python'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download PC Helper</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerMouseAction('open_app', 'Open Adobe Photoshop', {
                            appName: 'photoshop',
                          })
                        }
                        className="px-3 py-1.5 rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-medium cursor-pointer"
                      >
                        Open Adobe Photoshop
                      </button>
                      <button
                        type="button"
                        onClick={handleExportJsx}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-800 text-slate-300 hover:text-slate-100 text-xs cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Export Menu .jsx</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Live Command Log */}
              <div className="lg:col-span-6 p-4 rounded-xl border border-slate-800 bg-[#090D16] flex flex-col min-h-[320px]">
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Mouse & Desktop Command Log ({desktopCommands.length})
                  </h3>
                  <span className="text-xs font-mono text-slate-500">
                    {desktopConnected ? 'PC Bridge' : inAppMouseEnabled ? 'In-App Cursor' : 'Paused'}
                  </span>
                </div>

                {desktopCommands.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2">
                    <p className="text-sm text-slate-300 font-medium">No mouse commands yet</p>
                    <p className="text-xs text-slate-500 max-w-xs">
                      Use the trackpad on the left or tell Jarvis &ldquo;Move mouse to 500, 300&rdquo;, &ldquo;Click Notes&rdquo;, or &ldquo;Scroll down&rdquo; — no download required.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-800/80 overflow-y-auto flex-1">
                    {desktopCommands.map((c) => (
                      <li key={c.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-100">{c.label}</div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {c.executionMode === 'pc' ? 'PC' : 'Browser'} · {c.cmd}
                            {c.detail ? ` · ${c.detail}` : ''}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-mono shrink-0 ${
                            c.status === 'executed'
                              ? 'text-emerald-400'
                              : c.status === 'error'
                                ? 'text-rose-400'
                                : c.status === 'sent'
                                  ? 'text-sky-400'
                                  : 'text-amber-400'
                          }`}
                        >
                          {c.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
