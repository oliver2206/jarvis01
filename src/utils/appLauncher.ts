export interface AppLaunchTarget {
  key: string;
  name: string;
  desktopUri?: string;
  webUrl?: string;
  altWebUrl?: string;
  altWebLabel?: string;
  builtinStudio?: 'menu' | 'images' | 'desktop';
  pcAppName: string;
}

const APP_DIRECTORY: AppLaunchTarget[] = [
  {
    key: 'spotify',
    name: 'Spotify',
    desktopUri: 'spotify:',
    webUrl: 'https://open.spotify.com',
    pcAppName: 'spotify',
  },
  {
    key: 'photoshop',
    name: 'Adobe Photoshop',
    webUrl: 'https://photoshop.adobe.com',
    altWebUrl: 'https://www.photopea.com',
    altWebLabel: 'Photopea Web',
    builtinStudio: 'menu',
    pcAppName: 'photoshop',
  },
  {
    key: 'youtube',
    name: 'YouTube',
    webUrl: 'https://www.youtube.com',
    pcAppName: 'youtube',
  },
  {
    key: 'discord',
    name: 'Discord',
    desktopUri: 'discord://',
    webUrl: 'https://discord.com/app',
    pcAppName: 'discord',
  },
  {
    key: 'vscode',
    name: 'VS Code',
    desktopUri: 'vscode://',
    webUrl: 'https://vscode.dev',
    pcAppName: 'vscode',
  },
  {
    key: 'figma',
    name: 'Figma',
    desktopUri: 'figma://',
    webUrl: 'https://www.figma.com',
    pcAppName: 'figma',
  },
  {
    key: 'notion',
    name: 'Notion',
    desktopUri: 'notion://',
    webUrl: 'https://www.notion.so',
    pcAppName: 'notion',
  },
  {
    key: 'slack',
    name: 'Slack',
    desktopUri: 'slack://',
    webUrl: 'https://app.slack.com',
    pcAppName: 'slack',
  },
  {
    key: 'whatsapp',
    name: 'WhatsApp',
    desktopUri: 'whatsapp://',
    webUrl: 'https://web.whatsapp.com',
    pcAppName: 'whatsapp',
  },
  {
    key: 'zoom',
    name: 'Zoom',
    desktopUri: 'zoommtg://',
    webUrl: 'https://app.zoom.us/wc',
    pcAppName: 'zoom',
  },
  {
    key: 'canva',
    name: 'Canva',
    webUrl: 'https://www.canva.com',
    pcAppName: 'canva',
  },
  {
    key: 'gmail',
    name: 'Gmail',
    webUrl: 'https://mail.google.com',
    pcAppName: 'gmail',
  },
  {
    key: 'calendar',
    name: 'Google Calendar',
    webUrl: 'https://calendar.google.com',
    pcAppName: 'calendar',
  },
  {
    key: 'drive',
    name: 'Google Drive',
    webUrl: 'https://drive.google.com',
    pcAppName: 'drive',
  },
  {
    key: 'github',
    name: 'GitHub',
    webUrl: 'https://github.com',
    pcAppName: 'github',
  },
  {
    key: 'chrome',
    name: 'Google Chrome',
    pcAppName: 'chrome',
  },
  {
    key: 'notepad',
    name: 'Notepad',
    pcAppName: 'notepad',
  },
  {
    key: 'calculator',
    name: 'Calculator',
    desktopUri: 'calculator:',
    pcAppName: 'calculator',
  },
];

const APP_ALIASES: Record<string, string> = {
  ps: 'photoshop',
  'adobe photoshop': 'photoshop',
  'adobe ps': 'photoshop',
  spopify: 'spotify',
  spotfy: 'spotify',
  'visual studio code': 'vscode',
  'vs code': 'vscode',
  code: 'vscode',
  yt: 'youtube',
  'google calendar': 'calendar',
  'google drive': 'drive',
  'google chrome': 'chrome',
  calc: 'calculator',
};

export function resolveAppLaunchTarget(rawName?: string): AppLaunchTarget | null {
  if (!rawName) return null;
  const cleaned = rawName.trim().toLowerCase();
  if (!cleaned) return null;

  const aliased = APP_ALIASES[cleaned] ?? cleaned;

  const exact = APP_DIRECTORY.find(
    (entry) => entry.key === aliased || entry.name.toLowerCase() === aliased
  );
  if (exact) return exact;

  const fuzzy = APP_DIRECTORY.find(
    (entry) =>
      aliased.includes(entry.key) ||
      entry.key.includes(aliased) ||
      entry.name.toLowerCase().includes(aliased)
  );
  if (fuzzy) return fuzzy;

  // Safe HTTPS domain fallback if user typed a site name like "reddit.com"
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleaned)) {
    try {
      const url = new URL(`https://${cleaned}`);
      if (url.protocol === 'https:') {
        return {
          key: cleaned,
          name: cleaned,
          webUrl: url.toString(),
          pcAppName: cleaned,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export const QUICK_LAUNCH_APPS = APP_DIRECTORY.slice(0, 12);
