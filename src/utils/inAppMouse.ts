export function clampViewportPoint(x: number, y: number): { x: number; y: number } {
  const maxX = Math.max(24, window.innerWidth - 24);
  const maxY = Math.max(24, window.innerHeight - 24);
  return {
    x: Math.round(Math.max(16, Math.min(maxX, x))),
    y: Math.round(Math.max(16, Math.min(maxY, y))),
  };
}

export function findTargetElement(query: string): HTMLElement | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;

  const aliases: Record<string, string[]> = {
    studio: ['studio', 'open menu & pc studio'],
    menu: ['menu & photo editor', 'open menu editor', 'studio'],
    images: ['online images', 'browse online images'],
    mouse: ['mouse manager', 'pc mouse', 'open mouse manager'],
    tasks: ['tasks'],
    notes: ['notes'],
    timers: ['timers'],
    macros: ['macros'],
    'talk live': ['talk live', 'end voice'],
    'voice reply': ['voice reply'],
    'new thread': ['new thread'],
    composer: ['ask jarvis', 'message'],
    chat: ['ask jarvis', 'message'],
  };

  const searchTerms = aliases[q] ?? [q];

  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      'button, a, input, textarea, select, [role="button"], [role="tab"]'
    )
  ).filter((el) => {
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.dataset.mouseIgnore === 'true') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0;
  });

  // 1. Exact or strong match on text, aria-label, or placeholder
  for (const term of searchTerms) {
    for (const el of candidates) {
      const label = (
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.getAttribute('placeholder') ||
        el.innerText ||
        ''
      )
        .trim()
        .toLowerCase();
      if (label === term) return el;
    }
  }

  // 2. Substring match
  for (const term of searchTerms) {
    for (const el of candidates) {
      const label = (
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.getAttribute('placeholder') ||
        el.innerText ||
        ''
      )
        .trim()
        .toLowerCase();
      if (label.includes(term)) return el;
    }
  }

  return null;
}

export function setReactControlValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function scrollNearestContainer(amount: number): string {
  // Positive amount scrolls up (negative scrollTop delta), negative scrolls down (positive scrollTop delta)
  const deltaY = amount < 0 ? Math.abs(amount) : -Math.abs(amount);
  const scrollables = Array.from(document.querySelectorAll<HTMLElement>('main div, .overflow-y-auto')).filter(
    (el) => el.scrollHeight > el.clientHeight + 20 && el.getBoundingClientRect().height > 120
  );

  const target = scrollables[scrollables.length - 1] ?? document.scrollingElement;
  if (target) {
    target.scrollBy({ top: deltaY, behavior: 'smooth' });
  }
  return deltaY > 0 ? `Scrolled down ${deltaY}px` : `Scrolled up ${Math.abs(deltaY)}px`;
}
