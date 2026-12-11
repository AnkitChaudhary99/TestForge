import crypto from 'node:crypto';
import type { Page } from 'playwright';
import {
  sanitizeUntrustedText,
  type DiscoveredElement,
  type DiscoveredPage,
  type LocatorCandidate,
  type PageMetadata,
} from '@testforge/shared';
import type { PageTelemetry } from './browserManager.js';

interface RawExtractedElement {
  elementType: string;
  tagName: string;
  role: string | null;
  accessibleName: string | null;
  label: string | null;
  placeholder: string | null;
  visibleText: string | null;
  testId: string | null;
  isVisible: boolean;
  revealOnHover: boolean;
  isEnabled: boolean;
  isRequired: boolean;
  isEditable: boolean;
  currentValue: string | null;
  checked: boolean | null;
  containerInfo: string | null;
  containerText: string | null;
  href: string | null;
  inputType: string | null;
  options: string[] | undefined;
  cssFallback: string;
}

interface RawPageInspection {
  title: string;
  headings: Array<{ level: number; text: string }>;
  landmarks: string[];
  formCount: number;
  linkCount: number;
  buttonCount: number;
  inputCount: number;
  tableCount: number;
  elements: RawExtractedElement[];
}

function buildLocatorCandidates(raw: RawExtractedElement): LocatorCandidate[] {
  const candidates: LocatorCandidate[] = [];

  if (raw.testId && !raw.role) {
    candidates.push({
      strategy: 'testid',
      value: raw.testId,
      confidence: 0.95,
    });
  }

  if (raw.role && raw.accessibleName) {
    candidates.push({
      strategy: 'role',
      role: raw.role,
      name: raw.accessibleName,
      value: `role=${raw.role}[name="${raw.accessibleName}"]`,
      confidence: 0.95,
    });
  }

  if (raw.label) {
    candidates.push({
      strategy: 'label',
      value: raw.label,
      confidence: 0.92,
    });
  }

  if (raw.testId && raw.role) {
    candidates.push({
      strategy: 'testid',
      value: raw.testId,
      confidence: 0.9,
    });
  }

  if (raw.placeholder) {
    candidates.push({
      strategy: 'placeholder',
      value: raw.placeholder,
      confidence: 0.86,
    });
  }

  if (raw.visibleText && raw.visibleText.length <= 80) {
    candidates.push({
      strategy: 'text',
      value: raw.visibleText,
      confidence: 0.78,
    });
  }

  if (raw.cssFallback) {
    candidates.push({
      strategy: 'css',
      value: raw.cssFallback,
      confidence: 0.55,
    });
  }

  return candidates;
}

export async function inspectPage(
  page: Page,
  depth: number,
  telemetry: PageTelemetry,
  loadTimeMs: number,
  screenshotPath?: string
): Promise<DiscoveredPage> {
  const url = page.url();

  const raw: RawPageInspection = await page.evaluate(() => {
    const clean = (s: string | null | undefined, max = 140): string | null => {
      if (!s) return null;
      const t = s
        .replace(/[\uE000-\uF8FF]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!t) return null;
      return t.length > max ? t.slice(0, max) : t;
    };

    const isElemVisible = (el: Element): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
      const isStyledToggle =
        el instanceof HTMLInputElement &&
        (el.type === 'checkbox' || el.type === 'radio');
      if (!isStyledToggle && parseFloat(style.opacity || '1') === 0) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const getImplicitRole = (el: Element): string | null => {
      const explicit = el.getAttribute('role');
      if (explicit) return explicit;
      const tag = el.tagName.toLowerCase();
      if (tag === 'a' && el.hasAttribute('href')) return 'link';
      if (tag === 'button') return 'button';
      if (tag === 'select') return 'combobox';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'nav') return 'navigation';
      if (tag === 'form') return 'form';
      if (tag === 'table') return 'table';
      if (tag === 'dialog') return 'dialog';
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'search') return 'searchbox';
        if (type === 'submit' || type === 'button' || type === 'reset') {
          return 'button';
        }
        if (type === 'hidden') return null;
        return 'textbox';
      }
      return null;
    };

    const getLabelText = (el: Element): string | null => {
      const ariaLabel = clean(el.getAttribute('aria-label'));
      if (ariaLabel) return ariaLabel;

      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const parts = labelledBy
          .split(/\s+/)
          .map((id) => clean(document.getElementById(id)?.textContent))
          .filter(Boolean);
        if (parts.length > 0) return parts.join(' ');
      }

      if (el instanceof HTMLElement && el.id) {
        const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (labelEl) {
          const text = clean(labelEl.textContent);
          if (text) return text;
        }
      }

      const parentLabel = el.closest('label');
      if (parentLabel) {
        const clone = parentLabel.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('input,select,textarea').forEach((n) => n.remove());
        const text = clean(clone.textContent);
        if (text) return text;
      }

      return null;
    };

    const getAccessibleName = (el: Element, label: string | null): string | null => {
      if (label) return label;
      const tag = el.tagName.toLowerCase();
      const placeholder = clean(el.getAttribute('placeholder'));
      if (tag === 'input') {
        const input = el as HTMLInputElement;
        if (['submit', 'button', 'reset'].includes(input.type)) {
          return clean(input.value) || clean(input.title);
        }
        if (input.type === 'checkbox' || input.type === 'radio') {
          return clean(input.title) || clean(input.name);
        }
        return placeholder || clean(input.title) || clean(input.name);
      }
      if (tag === 'table') {
        const caption = el.querySelector('caption');
        if (caption) {
          const captionText = clean(caption.textContent, 60);
          if (captionText) return captionText;
        }
        return clean(el.getAttribute('title') || el.getAttribute('summary'), 60);
      }
      if (tag === 'form' || tag === 'nav' || tag === 'dialog') {
        return clean(el.getAttribute('title'), 60);
      }
      if (tag === 'a') {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('script,style,small,.helper,.hint,.sr-only').forEach((n) => n.remove());
        const ownText = clean(clone.textContent);
        if (ownText) return ownText;
      }
      const text = clean(el.textContent);
      if (text) return text;
      const img = el.querySelector('img[alt]');
      if (img) return clean(img.getAttribute('alt'));
      const svgTitle = el.querySelector('svg title');
      if (svgTitle) return clean(svgTitle.textContent);
      return clean(el.getAttribute('title')) || placeholder;
    };

    const getItemContainer = (el: Element): Element | null =>
      el.closest('li,tr,[role="listitem"],[role="row"],article,[role="article"]');

    const getContainerText = (el: Element): string | null => {
      const itemContainer = getItemContainer(el);
      if (!itemContainer || itemContainer === el) return null;
      const clone = itemContainer.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('button,script,style').forEach((n) => n.remove());
      return clean(clone.textContent, 100);
    };

    const getContainerInfo = (el: Element): string | null => {
      const container = el.closest(
        'li,tr,[role="listitem"],[role="row"],dialog,[role="dialog"],form,nav,header,main,footer,section,article'
      );
      if (!container || container === el) return null;
      const tag = container.tagName.toLowerCase();
      const aria = clean(container.getAttribute('aria-label'), 60);
      if (aria) return `${tag} (${aria})`;
      const heading = clean(container.querySelector('h1,h2,h3,h4')?.textContent, 60);
      if (heading) return `${tag} ("${heading}")`;
      if (['li', 'tr', 'article'].includes(tag) || container.getAttribute('role') === 'listitem' || container.getAttribute('role') === 'row') {
        const itemText = getContainerText(el);
        if (itemText) return `${tag} ("${itemText.slice(0, 60)}")`;
      }
      return tag;
    };

    const buildCssFallback = (el: Element): string => {
      if (el.id && !/^\d/.test(el.id) && !el.id.includes(':')) {
        return `#${CSS.escape(el.id)}`;
      }
      const tag = el.tagName.toLowerCase();
      const testId =
        el.getAttribute('data-testid') ||
        el.getAttribute('data-test') ||
        el.getAttribute('data-cy');
      if (testId) {
        return `[data-testid="${CSS.escape(testId)}"]`;
      }
      const ariaLabel = clean(el.getAttribute('aria-label'), 80);
      if (ariaLabel) {
        return `${tag}[aria-label="${CSS.escape(ariaLabel)}"]`;
      }
      const name = el.getAttribute('name');
      if (name) {
        return `${tag}[name="${CSS.escape(name)}"]`;
      }
      const parts: string[] = [];
      let cur: Element | null = el;
      let depthCount = 0;
      while (cur && cur.tagName.toLowerCase() !== 'body' && depthCount < 4) {
        const t = cur.tagName.toLowerCase();
        const parentEl: Element | null = cur.parentElement;
        if (!parentEl) {
          parts.unshift(t);
          break;
        }
        const siblings = Array.from(parentEl.children).filter(
          (c) => c.tagName === cur!.tagName
        );
        if (siblings.length > 1) {
          const idx = siblings.indexOf(cur) + 1;
          parts.unshift(`${t}:nth-of-type(${idx})`);
        } else {
          parts.unshift(t);
        }
        cur = parentEl;
        depthCount++;
      }
      return parts.join(' > ') || tag;
    };

    const classifyElementType = (el: Element, role: string | null): string => {
      const tag = el.tagName.toLowerCase();
      if (tag === 'a') return 'link';
      if (tag === 'button' || role === 'button') return 'button';
      if (tag === 'select' || role === 'combobox') return 'select';
      if (tag === 'textarea') return 'textarea';
      if (tag === 'form') return 'form';
      if (tag === 'nav' || role === 'navigation') return 'navigation';
      if (tag === 'table') return 'table';
      if (tag === 'dialog' || role === 'dialog') return 'modal';
      if (role === 'tab') return 'tab';
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'email') return 'email_input';
        if (type === 'password') return 'password_input';
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'search') return 'search_input';
        if (['submit', 'button', 'reset'].includes(type)) return 'button';
        return 'text_input';
      }
      if (role === 'searchbox') return 'search_input';
      if (role === 'checkbox' || role === 'switch') return 'checkbox';
      if (role === 'radio') return 'radio';
      if (role === 'menuitem') return 'menu_item';
      if (
        !role &&
        ['label', 'span', 'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em'].includes(
          tag
        ) &&
        el.getAttribute('contenteditable') !== 'true'
      ) {
        return 'static_label';
      }
      return 'interactive_control';
    };

    const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4'))
      .filter((h) => isElemVisible(h))
      .slice(0, 20)
      .map((h) => ({
        level: Number(h.tagName.slice(1)),
        text: clean(h.textContent, 120) || '',
      }))
      .filter((h) => h.text.length > 0);

    const landmarks = Array.from(
      document.querySelectorAll('header,nav,main,footer,aside,[role="banner"],[role="main"],[role="navigation"]')
    )
      .map((l) => l.getAttribute('role') || l.tagName.toLowerCase())
      .filter((v, idx, arr) => arr.indexOf(v) === idx);

    const candidateSelector = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'select',
      'textarea',
      'form',
      'nav',
      'table',
      'dialog',
      '[role="button"]',
      '[role="link"]',
      '[role="textbox"]',
      '[role="searchbox"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="combobox"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="switch"]',
      '[role="dialog"]',
      '[contenteditable="true"]',
      '[data-testid]',
    ].join(',');

    const seen = new Set<Element>();
    const rawNodes = Array.from(document.querySelectorAll(candidateSelector)).filter((el) => {
      if (seen.has(el)) return false;
      seen.add(el);
      return true;
    });

    const elements: RawExtractedElement[] = [];
    for (const el of rawNodes.slice(0, 180)) {
      const visible = isElemVisible(el);
      const tagName = el.tagName.toLowerCase();
      const itemContainer = getItemContainer(el);
      const inVisibleRow = Boolean(itemContainer && isElemVisible(itemContainer));
      const hasExplicitIdentity = Boolean(
        el.getAttribute('aria-label') ||
          el.getAttribute('title') ||
          el.getAttribute('data-testid') ||
          clean(el.textContent, 60)
      );

      // Include visible elements, forms, plus hover-revealed interactive controls inside visible rows/items.
      const revealOnHover =
        !visible &&
        inVisibleRow &&
        hasExplicitIdentity &&
        (tagName === 'button' ||
          tagName === 'a' ||
          el.getAttribute('role') === 'button');

      if (!visible && tagName !== 'form' && !revealOnHover) continue;

      const role = getImplicitRole(el);
      const label = getLabelText(el);
      const placeholder = clean(el.getAttribute('placeholder'));
      const visibleText =
        tagName === 'form' || tagName === 'nav' || tagName === 'table'
          ? null
          : clean(el.textContent, 120);
      const accessibleName = getAccessibleName(el, label);
      const testId =
        clean(el.getAttribute('data-testid')) ||
        clean(el.getAttribute('data-test')) ||
        clean(el.getAttribute('data-cy'));
      const isDisabled =
        el.hasAttribute('disabled') ||
        el.getAttribute('aria-disabled') === 'true';
      const isRequired =
        el.hasAttribute('required') ||
        el.getAttribute('aria-required') === 'true';
      const isEditable =
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        el.getAttribute('contenteditable') === 'true' ||
        role === 'textbox' ||
        role === 'searchbox' ||
        role === 'combobox' ||
        (el instanceof HTMLInputElement &&
          !['button', 'submit', 'reset', 'checkbox', 'radio', 'hidden'].includes(
            (el.type || 'text').toLowerCase()
          ));

      let currentValue: string | null = null;
      let checked: boolean | null = null;
      let inputType: string | null = null;
      let options: string[] | undefined;

      if (el instanceof HTMLInputElement) {
        inputType = el.type || 'text';
        if (el.type === 'checkbox' || el.type === 'radio') {
          checked = el.checked;
        } else if (el.type !== 'password') {
          currentValue = clean(el.value, 100);
        }
      } else if (el instanceof HTMLTextAreaElement) {
        currentValue = clean(el.value, 100);
      } else if (el instanceof HTMLSelectElement) {
        currentValue = clean(el.value, 100);
        options = Array.from(el.options)
          .slice(0, 25)
          .map((o) => clean(o.textContent, 60) || o.value)
          .filter(Boolean);
      } else if (role === 'checkbox' || role === 'switch' || role === 'radio') {
        const ariaChecked = el.getAttribute('aria-checked');
        if (ariaChecked === 'true') checked = true;
        if (ariaChecked === 'false') checked = false;
      }

      const href =
        el instanceof HTMLAnchorElement && el.href ? el.href : null;

      elements.push({
        elementType: classifyElementType(el, role),
        tagName,
        role,
        accessibleName,
        label,
        placeholder,
        visibleText,
        testId,
        isVisible: visible,
        revealOnHover,
        isEnabled: !isDisabled,
        isRequired,
        isEditable,
        currentValue,
        checked,
        containerInfo: getContainerInfo(el),
        containerText: getContainerText(el),
        href,
        inputType,
        options,
        cssFallback: buildCssFallback(el),
      });
    }

    return {
      title: clean(document.title, 200) || '(Untitled Page)',
      headings,
      landmarks,
      formCount: document.querySelectorAll('form').length,
      linkCount: document.querySelectorAll('a[href]').length,
      buttonCount: document.querySelectorAll('button,[role="button"],input[type="submit"]').length,
      inputCount: document.querySelectorAll('input:not([type="hidden"]),textarea,select').length,
      tableCount: document.querySelectorAll('table').length,
      elements,
    };
  });

  const slugCounters = new Map<string, number>();
  const elements: DiscoveredElement[] = raw.elements.map((item) => {
    const baseName = (
      item.accessibleName ||
      item.label ||
      item.placeholder ||
      item.testId ||
      item.tagName
    )
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);
    const keyBase = `${item.elementType}_${baseName || 'item'}`;
    const nextIdx = (slugCounters.get(keyBase) ?? 0) + 1;
    slugCounters.set(keyBase, nextIdx);

    return {
      elementId: `el_${keyBase}_${nextIdx}`,
      pageUrl: url,
      elementType: item.elementType,
      tagName: item.tagName,
      role: item.role,
      accessibleName: sanitizeUntrustedText(item.accessibleName, 140) || null,
      label: sanitizeUntrustedText(item.label, 140) || null,
      placeholder: sanitizeUntrustedText(item.placeholder, 140) || null,
      visibleText: sanitizeUntrustedText(item.visibleText, 140) || null,
      testId: item.testId,
      isVisible: item.isVisible,
      revealOnHover: item.revealOnHover,
      isEnabled: item.isEnabled,
      isRequired: item.isRequired,
      isEditable: item.isEditable,
      currentValue: sanitizeUntrustedText(item.currentValue, 100) || null,
      checked: item.checked,
      containerInfo: sanitizeUntrustedText(item.containerInfo, 100) || null,
      containerText: sanitizeUntrustedText(item.containerText, 100) || null,
      href: item.href,
      inputType: item.inputType,
      options: item.options,
      locators: buildLocatorCandidates(item),
    };
  });

  const signatureSource = JSON.stringify({
    url,
    title: raw.title,
    headings: raw.headings.map((h) => h.text),
    elements: elements.slice(0, 60).map((e) => ({
      t: e.elementType,
      r: e.role,
      n: e.accessibleName,
      v: e.currentValue,
      c: e.checked,
      ct: e.containerText,
    })),
  });
  const domHash = crypto
    .createHash('sha256')
    .update(signatureSource)
    .digest('hex')
    .slice(0, 16);

  const metadata: PageMetadata = {
    headings: raw.headings.map((h) => ({
      level: h.level,
      text: sanitizeUntrustedText(h.text, 120),
    })),
    landmarks: raw.landmarks,
    formCount: raw.formCount,
    linkCount: raw.linkCount,
    buttonCount: raw.buttonCount,
    inputCount: raw.inputCount,
    tableCount: raw.tableCount,
    domHash,
    loadTimeMs,
    consoleErrors: [...telemetry.consoleErrors],
    networkErrors: [...telemetry.networkErrors],
  };

  return {
    url,
    title: sanitizeUntrustedText(raw.title, 200),
    depth,
    discoveredAt: new Date().toISOString(),
    screenshotPath,
    metadata,
    elements,
  };
}
