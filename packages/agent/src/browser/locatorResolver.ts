import type { Locator, Page } from 'playwright';
import type {
  DiscoveredElement,
  LocatorCandidate,
  TargetSelector,
} from '@testforge/shared';

export interface ResolvedLocatorResult {
  locator: Locator;
  strategyUsed: string;
  matchedCount: number;
  attemptedStrategies: string[];
}

export class LocatorResolutionError extends Error {
  public readonly attemptedStrategies: string[];

  constructor(message: string, attemptedStrategies: string[]) {
    super(message);
    this.name = 'LocatorResolutionError';
    this.attemptedStrategies = attemptedStrategies;
  }
}

const GENERIC_CONTAINER_SELECTOR =
  'li, tr, [role="listitem"], [role="row"], article, [role="article"], section, [role="dialog"], form, div[data-testid]';

const CONTAINER_ROLES = new Set([
  'table',
  'form',
  'navigation',
  'region',
  'dialog',
  'grid',
  'list',
]);

const MAX_CONTAINER_NAME_LENGTH = 60;

/**
 * Strip implausible ARIA accessible names (multi-line text or >60-char concatenated
 * table/form body dumps) so locator construction never treats cell text as a role name.
 */
export function sanitizeRoleAccessibleName(
  role: string | undefined,
  name: string | undefined | null
): string | undefined {
  if (!name) return undefined;
  const trimmed = name.trim();
  if (!trimmed) return undefined;
  const normalizedRole = role?.toLowerCase();
  if (normalizedRole && CONTAINER_ROLES.has(normalizedRole)) {
    if (trimmed.length > MAX_CONTAINER_NAME_LENGTH || /[\r\n]/.test(trimmed)) {
      return undefined;
    }
  } else if (trimmed.length > 100 && /[\r\n]/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function inferRoleFromDescription(description: string): string | undefined {
  const d = description.toLowerCase();
  if (/\b(checkbox|check box|toggle|tick)\b/.test(d)) return 'checkbox';
  if (/\b(radio)\b/.test(d)) return 'radio';
  if (/\b(search|searchbox)\b/.test(d)) return 'searchbox';
  if (/\b(dropdown|select|combobox)\b/.test(d)) return 'combobox';
  if (/\b(tab)\b/.test(d)) return 'tab';
  if (/\b(link|anchor)\b/.test(d)) return 'link';
  if (/\b(input|textbox|field|textarea)\b/.test(d)) return 'textbox';
  if (/\b(button|btn|delete|remove|submit|save|cancel|add|edit|close)\b/.test(d)) {
    return 'button';
  }
  return undefined;
}

function tokenize(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function inferContainerTextFromLiveDom(
  target: TargetSelector,
  discoveredElements: DiscoveredElement[]
): string | undefined {
  if (target.containerText) return target.containerText;

  const descLower = target.description.toLowerCase();
  const candidates = new Set<string>();
  for (const el of discoveredElements) {
    if (el.containerText && el.containerText.length >= 2) {
      candidates.add(el.containerText);
    }
  }

  let bestMatch: string | undefined;
  for (const candidate of candidates) {
    // Do not infer a parent container if the candidate text is identical to the element's own accessibleName/text.
    if (
      target.accessibleName &&
      candidate.toLowerCase() === target.accessibleName.toLowerCase()
    ) {
      continue;
    }
    if (descLower.includes(candidate.toLowerCase())) {
      if (!bestMatch || candidate.length > bestMatch.length) {
        bestMatch = candidate;
      }
    }
  }
  return bestMatch;
}

function findBestMatchingElements(
  target: TargetSelector,
  discoveredElements: DiscoveredElement[],
  inferredRole?: string,
  containerText?: string
): DiscoveredElement[] {
  const descTokens = new Set(tokenize(target.description));
  const stopWords = new Set(['for', 'the', 'and', 'with', 'from', 'into', 'item', 'task', 'element']);
  const meaningfulTokens = Array.from(descTokens).filter((t) => !stopWords.has(t));

  const scored: Array<{ el: DiscoveredElement; score: number }> = [];

  const desiredRole = target.role || inferredRole;
  const isRoleCompatible = (el: DiscoveredElement, wanted: string | undefined) => {
    if (!wanted) return true;
    if (
      (wanted === 'textbox' || wanted === 'searchbox') &&
      el.isEditable === false
    ) {
      return false;
    }
    if (!el.role) return true;
    if (el.role === wanted) return true;
    if (
      (wanted === 'textbox' || wanted === 'searchbox') &&
      (el.role === 'textbox' || el.role === 'searchbox')
    ) {
      return true;
    }
    if (
      (wanted === 'checkbox' || wanted === 'switch') &&
      (el.role === 'checkbox' || el.role === 'switch')
    ) {
      return true;
    }
    return false;
  };

  for (const el of discoveredElements) {
    if (!isRoleCompatible(el, desiredRole)) {
      continue;
    }

    let score = 0;
    if (target.elementId && el.elementId === target.elementId) {
      score += 100;
    }
    if (containerText && el.containerText) {
      const ctLower = el.containerText.toLowerCase();
      const targetCtLower = containerText.toLowerCase();
      if (ctLower === targetCtLower || ctLower.includes(targetCtLower)) {
        score += 35;
      }
    }
    let roleMatched = false;
    if (desiredRole && el.role === desiredRole) {
      roleMatched = true;
      score += 20;
    }

    let textOverlap = 0;
    const elTextBag = [
      el.accessibleName,
      el.label,
      el.placeholder,
      el.visibleText,
      el.testId,
      el.containerInfo,
      el.containerText,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    for (const token of meaningfulTokens) {
      if (elTextBag.includes(token)) {
        textOverlap += 10;
      }
    }
    score += textOverlap;

    // Require either exact elementId, container match, or text overlap — never match solely on generic role.
    const hasSpecificMatch =
      (target.elementId && el.elementId === target.elementId) ||
      (containerText &&
        el.containerText?.toLowerCase().includes(containerText.toLowerCase())) ||
      textOverlap > 0;

    if (hasSpecificMatch && (score >= 25 || (roleMatched && textOverlap > 0))) {
      scored.push({ el, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.el);
}

export async function resolveContainerLocator(
  page: Page,
  options: {
    containerText?: string;
    containerRole?: string;
    containerSelector?: string;
  }
): Promise<{ locator: Locator; label: string } | null> {
  const { containerText, containerRole, containerSelector } = options;
  if (!containerText && !containerRole && !containerSelector) {
    return null;
  }

  if (containerSelector) {
    const base = page.locator(containerSelector);
    const scoped = containerText
      ? base.filter({ hasText: containerText })
      : base;
    if ((await scoped.count()) > 0) {
      return {
        locator: scoped.first(),
        label: `container(${containerSelector}${
          containerText ? `:hasText("${containerText}")` : ''
        })`,
      };
    }
  }

  if (containerRole) {
    type AriaRole = Parameters<Page['getByRole']>[0];
    const base = page.getByRole(containerRole as AriaRole);
    const scoped = containerText
      ? base.filter({ hasText: containerText })
      : base;
    const cnt = await scoped.count();
    if (cnt > 0) {
      // Prefer the last/innermost matching visible container if nested.
      for (let i = cnt - 1; i >= 0; i--) {
        const nth = scoped.nth(i);
        if (await nth.isVisible().catch(() => false)) {
          return {
            locator: nth,
            label: `container(role=${containerRole}${
              containerText ? `, text="${containerText}"` : ''
            })`,
          };
        }
      }
    }
  }

  if (containerText) {
    // Generic semantic item/row/card containers ordered from specific to broad.
    const containerGroups = [
      'li, tr, [role="listitem"], [role="row"], article, [role="article"]',
      'section, [role="region"], [role="dialog"], form',
      GENERIC_CONTAINER_SELECTOR,
    ];

    for (const sel of containerGroups) {
      const candidates = page.locator(sel).filter({ hasText: containerText });
      const count = await candidates.count();
      if (count === 0) continue;

      // Pick the innermost visible container whose own text contains containerText
      // (avoiding a parent wrapper when multiple nested containers match).
      let bestIdx = -1;
      let smallestLen = Number.POSITIVE_INFINITY;
      const limit = Math.min(count, 20);
      for (let i = 0; i < limit; i++) {
        const nth = candidates.nth(i);
        const visible = await nth.isVisible().catch(() => false);
        if (!visible) continue;
        const txtLen = await nth
          .innerText()
          .then((t) => t.length)
          .catch(() => Number.POSITIVE_INFINITY);
        if (txtLen < smallestLen) {
          smallestLen = txtLen;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        return {
          locator: candidates.nth(bestIdx),
          label: `container(hasText="${containerText}")`,
        };
      }
    }
  }

  return null;
}

function buildCandidatesFromTarget(
  target: TargetSelector,
  discoveredElements: DiscoveredElement[],
  resolvedContainerText?: string
): LocatorCandidate[] {
  const candidates: LocatorCandidate[] = [];
  const inferredRole = inferRoleFromDescription(target.description);
  const FORM_CONTROL_AND_BUTTON_ROLES = new Set([
    'checkbox',
    'radio',
    'textbox',
    'searchbox',
    'combobox',
    'switch',
    'button',
  ]);
  const NON_BUTTON_INPUT_ROLES = new Set([
    'checkbox',
    'radio',
    'textbox',
    'searchbox',
    'combobox',
    'switch',
  ]);

  const effectiveFormRole = target.role || inferredRole;
  const sanitizedAccessibleName = sanitizeRoleAccessibleName(
    effectiveFormRole,
    target.accessibleName
  );
  const sanitizedLabel = sanitizeRoleAccessibleName(effectiveFormRole, target.label);
  const sanitizedText = sanitizeRoleAccessibleName(effectiveFormRole, target.text);

  const isFormControlTarget = Boolean(
    effectiveFormRole && FORM_CONTROL_AND_BUTTON_ROLES.has(effectiveFormRole)
  );
  const isEditableControlTarget = Boolean(
    effectiveFormRole && NON_BUTTON_INPUT_ROLES.has(effectiveFormRole)
  );

  const strippedControlLabel = target.description
    .replace(
      /\b(input|field|textbox|searchbox|text\s*box|textarea|checkbox|check\s*box|select|dropdown|combobox|button|btn|control|validation)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  const preferredControlName =
    sanitizedAccessibleName ||
    sanitizedLabel ||
    sanitizedText ||
    (strippedControlLabel.length >= 2 ? strippedControlLabel : undefined);

  if (target.testId) {
    candidates.push({
      strategy: 'testid',
      value: target.testId,
      confidence: 0.94,
    });
  }
  if (target.role && sanitizedAccessibleName) {
    candidates.push({
      strategy: 'role',
      role: target.role,
      name: sanitizedAccessibleName,
      value: `role=${target.role}[name="${sanitizedAccessibleName}"]`,
      confidence: 0.96,
    });
  }
  if (sanitizedLabel) {
    candidates.push({
      strategy: 'label',
      value: sanitizedLabel,
      confidence: 0.92,
    });
  }
  if (target.placeholder) {
    candidates.push({
      strategy: 'placeholder',
      value: target.placeholder,
      confidence: 0.86,
    });
  }

  // For form-control targets when explicit role+accessibleName were not both supplied
  // (e.g. { description: 'Username input', text: 'Username' }), prioritize role + label
  // lookups BEFORE broad page-wide getByText(...) substring matching.
  // Never add an unqualified label() fallback when target.role is explicitly fixed, so
  // requesting role="textbox" cannot silently match a checkbox's aria-label/label.
  if (isFormControlTarget && preferredControlName && !(target.role && sanitizedAccessibleName)) {
    candidates.push({
      strategy: 'role',
      role: effectiveFormRole!,
      name: preferredControlName,
      value: `role=${effectiveFormRole}[name="${preferredControlName}"]`,
      confidence: 0.9,
    });
    if (isEditableControlTarget && !target.role) {
      candidates.push({
        strategy: 'label',
        value: preferredControlName,
        confidence: 0.88,
      });
    }
  }

  const textMatchesContainer = Boolean(
    sanitizedText &&
      resolvedContainerText &&
      resolvedContainerText.toLowerCase().includes(sanitizedText.toLowerCase())
  );
  const preferInferredFormRoleOverText = Boolean(
    inferredRole && NON_BUTTON_INPUT_ROLES.has(inferredRole) && textMatchesContainer
  );

  // Exact elementId match from live discoveredElements.
  if (target.elementId) {
    const matched = discoveredElements.find(
      (e) => e.elementId === target.elementId
    );
    if (matched) {
      candidates.push(...matched.locators);
    }
  }

  if (target.role && !sanitizedAccessibleName && sanitizedText) {
    candidates.push({
      strategy: 'role',
      role: target.role,
      name: sanitizedText,
      value: `role=${target.role}[name="${sanitizedText}"]`,
      confidence: 0.82,
    });
  }

  // Semantic matching against live discovered DOM elements when explicit identifiers
  // are absent OR when a form-control target only gave target.text (avoiding ambiguous prose text).
  const hasExplicitSemanticField = Boolean(
    sanitizedAccessibleName ||
      sanitizedLabel ||
      target.placeholder ||
      target.testId ||
      (sanitizedText && !isFormControlTarget && !preferInferredFormRoleOverText)
  );

  // When containerText + role are known, include container-scoped role lookup.
  const effectiveRole = target.role || inferredRole;
  if (
    effectiveRole &&
    (resolvedContainerText ||
      (target.role && !sanitizedAccessibleName && !sanitizedText))
  ) {
    candidates.push({
      strategy: 'role',
      role: effectiveRole,
      name: sanitizedAccessibleName || undefined,
      value: sanitizedAccessibleName
        ? `role=${effectiveRole}[name="${sanitizedAccessibleName}"]`
        : `role=${effectiveRole}`,
      confidence: 0.75,
    });
    if (
      !hasExplicitSemanticField &&
      resolvedContainerText &&
      effectiveRole === 'checkbox'
    ) {
      candidates.push({
        strategy: 'css',
        value: 'input[type="checkbox"], [role="checkbox"], [role="switch"]',
        confidence: 0.72,
      });
    } else if (
      !hasExplicitSemanticField &&
      resolvedContainerText &&
      effectiveRole === 'radio'
    ) {
      candidates.push({
        strategy: 'css',
        value: 'input[type="radio"], [role="radio"]',
        confidence: 0.72,
      });
    }
  }

  if (!hasExplicitSemanticField) {
    const matchedElements = findBestMatchingElements(
      target,
      discoveredElements,
      inferredRole,
      resolvedContainerText
    );
    for (const el of matchedElements) {
      candidates.push(...el.locators);
    }
  }

  if (sanitizedText && !preferInferredFormRoleOverText) {
    candidates.push({
      strategy: 'text',
      value: sanitizedText,
      confidence: isFormControlTarget ? 0.6 : 0.78,
    });
  }

  if (target.cssFallback) {
    candidates.push({
      strategy: 'css',
      value: target.cssFallback,
      confidence: 0.55,
    });
  }

  // Deduplicate identical strategy+value entries while preserving priority order.
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = `${c.strategy}:${c.role ?? ''}:${c.name ?? ''}:${c.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function candidateToLocator(
  scope: Page | Locator,
  c: LocatorCandidate,
  exact = false
): Locator | null {
  switch (c.strategy) {
    case 'role': {
      if (!c.role) return null;
      type AriaRole = Parameters<Page['getByRole']>[0];
      const safeName = sanitizeRoleAccessibleName(c.role, c.name);
      return scope.getByRole(c.role as AriaRole, {
        name: safeName,
        exact,
      });
    }
    case 'label':
      return scope.getByLabel(c.value, { exact });
    case 'placeholder':
      return scope.getByPlaceholder(c.value, { exact });
    case 'testid':
      return scope.getByTestId(c.value);
    case 'text':
      return scope.getByText(c.value, { exact });
    case 'css':
      return scope.locator(c.value);
    default:
      return null;
  }
}

async function findVisibleIndices(
  baseLocator: Locator,
  totalCount: number
): Promise<number[]> {
  const limit = Math.min(totalCount, 12);
  const visibleIndices: number[] = [];
  for (let i = 0; i < limit; i++) {
    const visible = await baseLocator
      .nth(i)
      .isVisible()
      .catch(() => false);
    if (visible) {
      visibleIndices.push(i);
    }
  }
  return visibleIndices;
}

interface SemanticTagRule {
  key: 'table' | 'form' | 'navigation' | 'heading';
  selector: string;
  label: string;
  stopWords: Set<string>;
  matches: (target: TargetSelector, descLower: string) => boolean;
}

const SEMANTIC_TAG_RULES: SemanticTagRule[] = [
  {
    key: 'table',
    selector: 'table, [role="table"]',
    label: 'tag(table)',
    stopWords: new Set(['table', 'element', 'data', 'results', 'list', 'view', 'grid', 'container']),
    matches: (t, d) =>
      t.role === 'table' ||
      (/\btable\b/.test(d) && !/\b(?:cell|row|column|header|th|td|tr)\b/.test(d)),
  },
  {
    key: 'form',
    selector: 'form, [role="form"]',
    label: 'tag(form)',
    stopWords: new Set(['form', 'element', 'container', 'section']),
    matches: (t, d) =>
      t.role === 'form' ||
      (/\bform\b/.test(d) &&
        !/\b(?:input|field|textbox|checkbox|radio|select|dropdown|button|submit)\b/.test(d)),
  },
  {
    key: 'navigation',
    selector: 'nav, [role="navigation"]',
    label: 'tag(nav)',
    stopWords: new Set(['navigation', 'nav', 'navbar', 'menu', 'bar', 'element', 'container']),
    matches: (t, d) =>
      t.role === 'navigation' || /\b(?:navigation|navbar|nav\s*bar|nav\s*menu)\b/.test(d),
  },
  {
    key: 'heading',
    selector: 'h1, h2, h3, h4, h5, h6, [role="heading"]',
    label: 'tag(heading)',
    stopWords: new Set(['heading', 'header', 'title', 'element']),
    matches: (t, d) => t.role === 'heading' || /\bheading\b/.test(d),
  },
];

async function resolveSemanticTagFallback(
  scope: Page | Locator,
  target: TargetSelector,
  requireVisible: boolean,
  allowAmbiguous: boolean,
  attempted: string[]
): Promise<ResolvedLocatorResult | null> {
  const descLower = (target.description || '').toLowerCase();

  for (const rule of SEMANTIC_TAG_RULES) {
    if (!rule.matches(target, descLower)) continue;

    // Never fall back to a generic tag (e.g. any visible <h1>) when the caller
    // supplied a specific expected text, label, placeholder, testId, or valid ARIA name
    // that failed to match.
    const hasSpecificIdentifier = Boolean(
      target.testId ||
        target.cssFallback ||
        target.placeholder ||
        sanitizeRoleAccessibleName(rule.key, target.accessibleName) ||
        sanitizeRoleAccessibleName(rule.key, target.label) ||
        sanitizeRoleAccessibleName(rule.key, target.text)
    );
    if (hasSpecificIdentifier) continue;

    try {
      const baseLocator = scope.locator(rule.selector);
      const totalCount = await baseLocator.count();
      if (totalCount === 0) {
        attempted.push(`${rule.label}: 0 matches`);
        continue;
      }

      const candidateIndices = requireVisible
        ? await findVisibleIndices(baseLocator, totalCount)
        : Array.from({ length: Math.min(totalCount, 12) }, (_, idx) => idx);

      if (candidateIndices.length === 0) {
        attempted.push(`${rule.label}: ${totalCount} match(es), none visible`);
        continue;
      }

      if (candidateIndices.length === 1 || allowAmbiguous) {
        const chosenIdx = candidateIndices[0];
        const chosenLoc = baseLocator.nth(chosenIdx);
        const elId = await chosenLoc.getAttribute('id').catch(() => null);
        const safeId = elId && /^[a-zA-Z][\w-]*$/.test(elId) ? elId : null;
        const strategyUsed = safeId ? `${rule.label} (#${safeId})` : rule.label;
        return {
          locator: chosenLoc,
          strategyUsed,
          matchedCount: candidateIndices.length,
          attemptedStrategies: [
            ...attempted,
            `${strategyUsed}: resolved (${candidateIndices.length} ${
              requireVisible ? 'visible' : 'match'
            })`,
          ],
        };
      }

      // Multiple semantic elements exist: disambiguate using id/aria-label/caption/summary keywords.
      const queryTokens = tokenize(
        [
          target.description,
          sanitizeRoleAccessibleName(rule.key, target.text) ?? '',
          sanitizeRoleAccessibleName(rule.key, target.accessibleName) ?? '',
        ].join(' ')
      ).filter((t) => !rule.stopWords.has(t));

      if (queryTokens.length > 0) {
        let bestIdx = -1;
        let bestScore = 0;
        let tie = false;

        for (const idx of candidateIndices) {
          const meta = await baseLocator
            .nth(idx)
            .evaluate((el) => {
              const id = el.getAttribute('id') || '';
              const ariaLabel = el.getAttribute('aria-label') || '';
              const title = el.getAttribute('title') || '';
              const summary = el.getAttribute('summary') || '';
              const caption = el.querySelector('caption')?.textContent || '';
              const ownHeading =
                el.tagName.toLowerCase().match(/^h[1-6]$/) || el.getAttribute('role') === 'heading'
                  ? el.textContent || ''
                  : '';
              return `${id} ${ariaLabel} ${title} ${summary} ${caption} ${ownHeading}`;
            })
            .catch(() => '');

          const metaTokens = tokenize(meta.replace(/[-_]/g, ' '));
          const score = queryTokens.filter((qt) => metaTokens.includes(qt)).length;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = idx;
            tie = false;
          } else if (score > 0 && score === bestScore) {
            tie = true;
          }
        }

        if (bestIdx >= 0 && bestScore > 0 && !tie) {
          const chosenLoc = baseLocator.nth(bestIdx);
          const elId = await chosenLoc.getAttribute('id').catch(() => null);
          const safeId = elId && /^[a-zA-Z][\w-]*$/.test(elId) ? elId : null;
          const strategyUsed = safeId ? `${rule.label} (#${safeId})` : rule.label;
          return {
            locator: chosenLoc,
            strategyUsed,
            matchedCount: 1,
            attemptedStrategies: [
              ...attempted,
              `${strategyUsed}: disambiguated among ${candidateIndices.length} visible matches`,
            ],
          };
        }
      }

      attempted.push(
        `${rule.label}: ambiguous (${candidateIndices.length} visible matches)`
      );
    } catch (err) {
      attempted.push(
        `${rule.label}: error (${err instanceof Error ? err.message : String(err)})`
      );
    }
  }

  return null;
}

export async function resolveTargetLocator(
  page: Page,
  target: TargetSelector,
  discoveredElements: DiscoveredElement[],
  options: {
    requireVisible?: boolean;
    allowAmbiguous?: boolean;
  } = {}
): Promise<ResolvedLocatorResult> {
  const requireVisible = options.requireVisible ?? true;
  const allowAmbiguous = options.allowAmbiguous ?? false;

  const inferredContainerText = inferContainerTextFromLiveDom(
    target,
    discoveredElements
  );

  const containerInfo = await resolveContainerLocator(page, {
    containerText: inferredContainerText,
    containerRole: target.containerRole,
    containerSelector: target.containerSelector,
  });

  const attempted: string[] = [];
  if (
    (inferredContainerText || target.containerRole || target.containerSelector) &&
    !containerInfo
  ) {
    attempted.push(
      `container(${
        inferredContainerText || target.containerRole || target.containerSelector
      }): 0 matches`
    );
  }

  const scope: Page | Locator = containerInfo ? containerInfo.locator : page;

  // If the target itself refers to the resolved container (e.g. role="listitem" or "row"
  // with containerText), return the container locator directly when it matches that role.
  const CONTAINER_ROLES = new Set(['listitem', 'row', 'article', 'region', 'dialog', 'form']);
  if (
    containerInfo &&
    target.role &&
    CONTAINER_ROLES.has(target.role) &&
    !target.label &&
    !target.placeholder
  ) {
    const tagMatchesRole = await containerInfo.locator
      .evaluate((el, wantedRole) => {
        const explicit = el.getAttribute('role');
        if (explicit === wantedRole) return true;
        const tag = el.tagName.toLowerCase();
        if (wantedRole === 'listitem' && tag === 'li') return true;
        if (wantedRole === 'row' && tag === 'tr') return true;
        if (wantedRole === 'article' && tag === 'article') return true;
        if (wantedRole === 'dialog' && tag === 'dialog') return true;
        if (wantedRole === 'form' && tag === 'form') return true;
        return false;
      }, target.role)
      .catch(() => false);
    if (tagMatchesRole) {
      return {
        locator: containerInfo.locator,
        strategyUsed: `${containerInfo.label} (self:${target.role})`,
        matchedCount: 1,
        attemptedStrategies: [
          ...attempted,
          `${containerInfo.label} (self:${target.role}): resolved`,
        ],
      };
    }
  }

  const candidates = buildCandidatesFromTarget(
    target,
    discoveredElements,
    inferredContainerText
  );

  let hoveredContainer = false;

  for (const candidate of candidates) {
    const baseLocator = candidateToLocator(scope, candidate, false);
    if (!baseLocator) continue;

    const label = containerInfo
      ? `${containerInfo.label} >> ${candidate.strategy}(${candidate.value})`
      : `${candidate.strategy}(${candidate.value})`;

    try {
      let totalCount = await baseLocator.count();
      if (totalCount === 0 && containerInfo && !hoveredContainer && requireVisible) {
        hoveredContainer = true;
        await containerInfo.locator.scrollIntoViewIfNeeded().catch(() => undefined);
        await containerInfo.locator.hover().catch(() => undefined);
        totalCount = await baseLocator.count();
      }
      if (totalCount === 0) {
        attempted.push(`${label}: 0 matches`);
        continue;
      }

      if (!requireVisible) {
        if (totalCount > 1 && !allowAmbiguous) {
          const exactLoc = candidateToLocator(scope, candidate, true);
          if (exactLoc && (await exactLoc.count()) === 1) {
            return {
              locator: exactLoc.first(),
              strategyUsed: `${label}[exact]`,
              matchedCount: 1,
              attemptedStrategies: [...attempted, `${label}[exact]: 1 match`],
            };
          }
          attempted.push(`${label}: ambiguous (${totalCount} matches)`);
          continue;
        }
        return {
          locator: baseLocator.first(),
          strategyUsed: label,
          matchedCount: totalCount,
          attemptedStrategies: [...attempted, `${label}: ${totalCount} match(es)`],
        };
      }

      let visibleIndices = await findVisibleIndices(baseLocator, totalCount);

      // Generic support for hover-revealed controls inside a resolved row/card/item container.
      if (visibleIndices.length === 0 && containerInfo && !hoveredContainer) {
        hoveredContainer = true;
        await containerInfo.locator.scrollIntoViewIfNeeded().catch(() => undefined);
        await containerInfo.locator.hover().catch(() => undefined);
        visibleIndices = await findVisibleIndices(baseLocator, totalCount);
      }

      if (visibleIndices.length === 0) {
        attempted.push(`${label}: ${totalCount} match(es), none visible`);
        continue;
      }

      if (visibleIndices.length === 1 || allowAmbiguous) {
        return {
          locator: baseLocator.nth(visibleIndices[0]),
          strategyUsed: label,
          matchedCount: visibleIndices.length,
          attemptedStrategies: [
            ...attempted,
            `${label}: resolved (${visibleIndices.length} visible)`,
          ],
        };
      }

      // Multiple visible matches: attempt exact match disambiguation before rejecting as ambiguous.
      const exactLoc = candidateToLocator(scope, candidate, true);
      if (exactLoc) {
        const exactTotal = await exactLoc.count();
        const exactVisible = await findVisibleIndices(exactLoc, exactTotal);
        if (exactVisible.length === 1) {
          return {
            locator: exactLoc.nth(exactVisible[0]),
            strategyUsed: `${label}[exact]`,
            matchedCount: 1,
            attemptedStrategies: [
              ...attempted,
              `${label}[exact]: resolved uniquely`,
            ],
          };
        }
      }

      attempted.push(
        `${label}: ambiguous (${visibleIndices.length} visible matches)`
      );
    } catch (err) {
      attempted.push(
        `${label}: error (${err instanceof Error ? err.message : String(err)})`
      );
    }
  }

  const semanticFallback = await resolveSemanticTagFallback(
    scope,
    target,
    requireVisible,
    allowAmbiguous,
    attempted
  );
  if (semanticFallback) {
    return semanticFallback;
  }

  throw new LocatorResolutionError(
    `Could not resolve target "${target.description}". Attempted: ${
      attempted.length > 0 ? attempted.join('; ') : 'no locator candidates available'
    }`,
    attempted
  );
}
