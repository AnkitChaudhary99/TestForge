import type { Page } from 'playwright';
import {
  isAllowedNavigationUrl,
  type DiscoveredElement,
  type StepAssertion,
  type StepExecutionResult,
  type TargetSelector,
  type TestStepDefinition,
} from '@testforge/shared';
import type { BrowserManager, PageTelemetry } from '../../browser/browserManager.js';
import { inspectPage } from '../../browser/domInspector.js';
import {
  LocatorResolutionError,
  resolveTargetLocator,
} from '../../browser/locatorResolver.js';

function matchesString(
  actual: string,
  expected: string,
  mode: 'exact' | 'contains' | 'regex' = 'contains'
): boolean {
  if (mode === 'exact') {
    return actual.trim() === expected.trim();
  }
  if (mode === 'regex') {
    return new RegExp(expected, 'i').test(actual);
  }
  return actual.toLowerCase().includes(expected.toLowerCase());
}

async function runAssertion(
  page: Page,
  assertion: StepAssertion,
  elements: DiscoveredElement[],
  timeoutMs: number
): Promise<{
  actualResult: string;
  strategyUsed?: string;
  attemptedStrategies?: string[];
}> {
  const mode = assertion.matchMode ?? 'contains';
  const expected = assertion.expectedValue ?? '';

  switch (assertion.type) {
    case 'page_title': {
      const title = await page.title();
      if (!matchesString(title, expected, mode)) {
        throw new Error(
          `Expected page title (${mode}) "${expected}", got "${title}"`
        );
      }
      return { actualResult: `Page title matched: "${title}"` };
    }

    case 'url_matches': {
      const url = page.url();
      if (!matchesString(url, expected, mode)) {
        throw new Error(`Expected URL (${mode}) "${expected}", got "${url}"`);
      }
      return { actualResult: `URL matched: "${url}"` };
    }

    case 'text_visible': {
      if (!expected) {
        throw new Error('Assertion text_visible requires expectedValue');
      }
      const locator = page.getByText(expected, { exact: mode === 'exact' }).first();
      await locator.waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 7000) });
      return {
        actualResult: `Text "${expected}" is visible on page`,
        strategyUsed: `text(${expected})`,
      };
    }

    case 'text_not_visible': {
      if (!expected) {
        throw new Error('Assertion text_not_visible requires expectedValue');
      }
      const locator = page.getByText(expected, { exact: mode === 'exact' });
      const count = await locator.count();
      let visibleCount = 0;
      for (let i = 0; i < Math.min(count, 10); i++) {
        if (await locator.nth(i).isVisible().catch(() => false)) {
          visibleCount++;
        }
      }
      if (visibleCount > 0) {
        throw new Error(
          `Expected text "${expected}" not to be visible, but found ${visibleCount} visible match(es)`
        );
      }
      return {
        actualResult: `Text "${expected}" is not visible on page`,
        strategyUsed: `text_not_visible(${expected})`,
      };
    }

    case 'element_exists': {
      if (!assertion.target) {
        throw new Error('Assertion element_exists requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: false,
        allowAmbiguous: true,
      });
      return {
        actualResult: `Element exists (${res.matchedCount} match(es))`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_visible': {
      if (!assertion.target) {
        throw new Error('Assertion element_visible requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: true,
      });
      await res.locator.waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 7000) });
      return {
        actualResult: `Element "${assertion.target.description}" is visible`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_hidden': {
      if (!assertion.target) {
        throw new Error('Assertion element_hidden requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: false,
        allowAmbiguous: true,
      });
      const visible = await res.locator.isVisible().catch(() => false);
      if (visible) {
        throw new Error(
          `Expected element "${assertion.target.description}" to be hidden, but it is visible`
        );
      }
      return {
        actualResult: `Element "${assertion.target.description}" is hidden`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_not_visible': {
      if (!assertion.target) {
        throw new Error('Assertion element_not_visible requires target');
      }
      try {
        const res = await resolveTargetLocator(page, assertion.target, elements, {
          requireVisible: true,
          allowAmbiguous: true,
        });
        throw new Error(
          `Expected element "${assertion.target.description}" not to be visible, but found ${res.matchedCount} visible match(es)`
        );
      } catch (err) {
        if (err instanceof LocatorResolutionError) {
          return {
            actualResult: `Element "${assertion.target.description}" is not visible`,
            attemptedStrategies: err.attemptedStrategies,
          };
        }
        throw err;
      }
    }

    case 'element_count': {
      if (!assertion.target) {
        throw new Error('Assertion element_count requires target');
      }
      const expectedCount = assertion.expectedCount ?? 1;
      try {
        const res = await resolveTargetLocator(page, assertion.target, elements, {
          requireVisible: false,
          allowAmbiguous: true,
        });
        if (res.matchedCount !== expectedCount) {
          throw new Error(
            `Expected ${expectedCount} matching element(s), found ${res.matchedCount}`
          );
        }
        return {
          actualResult: `Matched expected count: ${res.matchedCount}`,
          strategyUsed: res.strategyUsed,
          attemptedStrategies: res.attemptedStrategies,
        };
      } catch (err) {
        if (expectedCount === 0 && err instanceof LocatorResolutionError) {
          return {
            actualResult: 'Matched expected count: 0 (element not present)',
            attemptedStrategies: err.attemptedStrategies,
          };
        }
        throw err;
      }
    }

    case 'text_content': {
      if (!assertion.target) {
        throw new Error('Assertion text_content requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: false,
      });
      const content = (await res.locator.innerText().catch(() => '')) || '';
      if (!matchesString(content, expected, mode)) {
        throw new Error(
          `Expected text (${mode}) "${expected}", got "${content.slice(0, 140)}"`
        );
      }
      return {
        actualResult: `Element text matched: "${content.slice(0, 100)}"`,
        strategyUsed: res.strategyUsed,
      };
    }

    case 'input_value': {
      const effectiveTarget = assertion.target;
      if (!effectiveTarget) {
        throw new Error('Assertion input_value requires target');
      }
      const res = await resolveTargetLocator(page, effectiveTarget, elements, {
        requireVisible: true,
      });
      const val = await res.locator.inputValue();
      if (!matchesString(val, expected, mode)) {
        throw new Error(`Expected input value "${expected}", got "${val}"`);
      }
      return {
        actualResult: `Input value matched: "${val}"`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_enabled': {
      if (!assertion.target) {
        throw new Error('Assertion element_enabled requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: false,
      });
      const enabled = await res.locator.isEnabled();
      if (!enabled) {
        throw new Error(`Expected "${assertion.target.description}" to be enabled`);
      }
      return {
        actualResult: `Element "${assertion.target.description}" is enabled`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_disabled': {
      if (!assertion.target) {
        throw new Error('Assertion element_disabled requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: false,
      });
      const disabled = await res.locator.isDisabled();
      if (!disabled) {
        throw new Error(`Expected "${assertion.target.description}" to be disabled`);
      }
      return {
        actualResult: `Element "${assertion.target.description}" is disabled`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_editable': {
      if (!assertion.target) {
        throw new Error('Assertion element_editable requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: true,
      });
      const editable = await res.locator.isEditable();
      if (!editable) {
        throw new Error(`Expected "${assertion.target.description}" to be editable`);
      }
      return {
        actualResult: `Element "${assertion.target.description}" is editable`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_readonly': {
      if (!assertion.target) {
        throw new Error('Assertion element_readonly requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: false,
      });
      const editable = await res.locator.isEditable();
      const hasReadonlyAttr = await res.locator
        .evaluate(
          (el) =>
            el.hasAttribute('readonly') ||
            el.getAttribute('aria-readonly') === 'true'
        )
        .catch(() => false);
      if (editable && !hasReadonlyAttr) {
        throw new Error(`Expected "${assertion.target.description}" to be read-only`);
      }
      return {
        actualResult: `Element "${assertion.target.description}" is read-only`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'element_interactable': {
      if (!assertion.target) {
        throw new Error('Assertion element_interactable requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: true,
      });
      const visible = await res.locator.isVisible();
      const enabled = await res.locator.isEnabled();
      if (!visible || !enabled) {
        throw new Error(
          `Expected "${assertion.target.description}" to be interactable (visible=${visible}, enabled=${enabled})`
        );
      }
      await res.locator.click({
        trial: true,
        timeout: Math.min(timeoutMs, 4000),
      });
      return {
        actualResult: `Element "${assertion.target.description}" is visible, enabled, and interactable`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'checkbox_checked': {
      if (!assertion.target) {
        throw new Error('Assertion checkbox_checked requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: true,
      });
      const checked = await res.locator.isChecked();
      const wantChecked = expected.toLowerCase() !== 'false';
      if (checked !== wantChecked) {
        throw new Error(
          `Expected checkbox checked=${wantChecked}, got checked=${checked}`
        );
      }
      return {
        actualResult: `Checkbox state verified: checked=${checked}`,
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'checkbox_unchecked': {
      if (!assertion.target) {
        throw new Error('Assertion checkbox_unchecked requires target');
      }
      const res = await resolveTargetLocator(page, assertion.target, elements, {
        requireVisible: true,
      });
      const checked = await res.locator.isChecked();
      if (checked) {
        throw new Error(`Expected checkbox to be unchecked, got checked=true`);
      }
      return {
        actualResult: 'Checkbox state verified: checked=false',
        strategyUsed: res.strategyUsed,
        attemptedStrategies: res.attemptedStrategies,
      };
    }

    case 'validation_feedback': {
      // Checks either native HTML5 validationMessage or visible feedback text/alert.
      if (assertion.target) {
        const res = await resolveTargetLocator(page, assertion.target, elements, {
          requireVisible: false,
        });
        const validityMsg = await res.locator
          .evaluate((el) => {
            if (
              el instanceof HTMLInputElement ||
              el instanceof HTMLSelectElement ||
              el instanceof HTMLTextAreaElement
            ) {
              return el.validationMessage || '';
            }
            return el.textContent || '';
          })
          .catch(() => '');
        if (validityMsg) {
          if (!expected || matchesString(validityMsg, expected, mode)) {
            return {
              actualResult: `Validation feedback detected: "${validityMsg.slice(0, 120)}"`,
              strategyUsed: res.strategyUsed,
            };
          }
        }
      }
      if (expected) {
        const textLoc = page.getByText(expected, { exact: false }).first();
        const visible = await textLoc.isVisible().catch(() => false);
        if (visible) {
          return {
            actualResult: `Validation message visible: "${expected}"`,
            strategyUsed: `text(${expected})`,
          };
        }
      }
      const invalidCount = await page.locator(':invalid,[role="alert"],.error,[aria-invalid="true"]').count();
      if (invalidCount > 0 && !expected) {
        return {
          actualResult: `Detected ${invalidCount} invalid/alert indicator(s) on form`,
        };
      }
      throw new Error(
        `No matching validation feedback observed${expected ? ` for "${expected}"` : ''}`
      );
    }
  }
}

export interface StepExecutionContext {
  page: Page;
  browserManager: BrowserManager;
  telemetry: PageTelemetry;
  elements: DiscoveredElement[];
  targetOrigin: string;
  allowLocalTargets: boolean;
  timeoutMs: number;
  overrideTarget?: TargetSelector;
  lastFillTargets?: Array<{ target: TargetSelector; targetSummary: string }>;
}

function resolveInputValueFallbackTarget(
  step: TestStepDefinition,
  ctx: StepExecutionContext,
  currentElements: DiscoveredElement[]
): TargetSelector | undefined {
  if (step.target) return step.target;

  const history = ctx.lastFillTargets ?? [];
  const stepDesc = (step.description || '').toLowerCase();
  const expectedVal = (step.assertion?.expectedValue || '').toLowerCase();

  // 1. Match against prior fill/clear steps in reverse recency order
  for (let i = history.length - 1; i >= 0; i--) {
    const entry = history[i];
    const candidates = [
      entry.targetSummary,
      entry.target.description,
      entry.target.accessibleName,
      entry.target.label,
      entry.target.placeholder,
    ]
      .filter((s): s is string => Boolean(s && s.trim().length > 1))
      .map((s) => s.toLowerCase());
    if (
      candidates.some(
        (c) => stepDesc.includes(c) || c.includes(stepDesc) || (expectedVal && c === expectedVal)
      )
    ) {
      return entry.target;
    }
  }

  // 2. Match against discovered editable/input elements mentioned in step description
  for (const el of currentElements) {
    if (!el.isEditable) continue;
    const labels = [el.accessibleName, el.label, el.placeholder]
      .filter((s): s is string => Boolean(s && s.trim().length >= 3))
      .map((s) => s.toLowerCase());
    if (labels.some((l) => stepDesc.includes(l))) {
      return {
        elementId: el.elementId,
        role: el.role ?? undefined,
        accessibleName: el.accessibleName ?? undefined,
        label: el.label ?? undefined,
        placeholder: el.placeholder ?? undefined,
        testId: el.testId ?? undefined,
        description: el.accessibleName || el.label || el.placeholder || step.description,
      };
    }
  }

  // 3. Fallback to most recent fill step target in this test case
  if (history.length > 0) {
    return history[history.length - 1].target;
  }

  return undefined;
}

export async function executeSingleStep(
  step: TestStepDefinition,
  ctx: StepExecutionContext
): Promise<{
  result: StepExecutionResult;
  updatedElements: DiscoveredElement[];
}> {
  const stepStart = Date.now();
  const target = ctx.overrideTarget ?? step.target;
  const targetSummary =
    target?.description || step.url || step.key || step.assertion?.type || step.action;
  let currentElements = ctx.elements;
  let strategyUsed: string | undefined;
  let attemptedStrategies: string[] | undefined;

  try {
    let actualResult = '';
    let shouldReExplore = Boolean(step.reExploreAfter);

    switch (step.action) {
      case 'navigate': {
        if (!step.url) throw new Error('navigate action missing url');
        if (
          !isAllowedNavigationUrl(step.url, ctx.targetOrigin, {
            allowLocalTargets: ctx.allowLocalTargets,
          })
        ) {
          throw new Error(`Blocked navigation to disallowed URL: ${step.url}`);
        }
        const navRes = await ctx.browserManager.navigateWithDiagnostics(
          ctx.page,
          step.url,
          { timeoutMs: ctx.timeoutMs, maxTransientRetries: 0 }
        );
        if (navRes.failureMessage) {
          throw new Error(navRes.failureMessage);
        }
        await ctx.browserManager.waitForPageStable(ctx.page);
        actualResult = `Navigated to ${ctx.page.url()}${
          navRes.statusCode ? ` (HTTP ${navRes.statusCode})` : ''
        }`;
        shouldReExplore = true;
        break;
      }

      case 'click': {
        if (!target) throw new Error('click action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.scrollIntoViewIfNeeded().catch(() => undefined);
        await resolved.locator.click({ timeout: ctx.timeoutMs });
        await ctx.browserManager.waitForPageStable(ctx.page);
        actualResult = `Clicked "${target.description}" via ${strategyUsed}`;
        shouldReExplore = true;
        break;
      }

      case 'fill': {
        if (!target) throw new Error('fill action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.scrollIntoViewIfNeeded().catch(() => undefined);
        const isFileInput = await resolved.locator
          .evaluate(
            (el) => el instanceof HTMLInputElement && el.type.toLowerCase() === 'file'
          )
          .catch(() => false);
        if (isFileInput) {
          await resolved.locator.setInputFiles({
            name: step.input?.trim() || 'testforge-sample.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('TestForge synthetic test upload'),
          });
          actualResult = `Attached synthetic file to "${target.description}"`;
        } else {
          await resolved.locator.fill(step.input ?? '', { timeout: ctx.timeoutMs });
          actualResult = `Filled "${target.description}"`;
        }
        break;
      }

      case 'clear': {
        if (!target) throw new Error('clear action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.fill('', { timeout: ctx.timeoutMs });
        actualResult = `Cleared "${target.description}"`;
        break;
      }

      case 'press': {
        if (!step.key) throw new Error('press action missing key');
        if (target) {
          const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
          strategyUsed = resolved.strategyUsed;
          await resolved.locator.press(step.key, { timeout: ctx.timeoutMs });
        } else {
          await ctx.page.keyboard.press(step.key);
        }
        if (step.key.toLowerCase() === 'enter') {
          await ctx.browserManager.waitForPageStable(ctx.page);
          shouldReExplore = true;
        }
        actualResult = `Pressed key "${step.key}"`;
        break;
      }

      case 'select_option': {
        if (!target) throw new Error('select_option action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        const val = step.input ?? '';
        try {
          await resolved.locator.selectOption({ label: val });
        } catch {
          await resolved.locator.selectOption(val);
        }
        actualResult = `Selected option "${val}" on "${target.description}"`;
        shouldReExplore = true;
        break;
      }

      case 'check': {
        if (!target) throw new Error('check action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.check({ timeout: ctx.timeoutMs });
        actualResult = `Checked "${target.description}"`;
        shouldReExplore = true;
        break;
      }

      case 'uncheck': {
        if (!target) throw new Error('uncheck action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.uncheck({ timeout: ctx.timeoutMs });
        actualResult = `Unchecked "${target.description}"`;
        shouldReExplore = true;
        break;
      }

      case 'select_radio': {
        if (!target) throw new Error('select_radio action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.check({ timeout: ctx.timeoutMs });
        actualResult = `Selected radio "${target.description}"`;
        break;
      }

      case 'hover': {
        if (!target) throw new Error('hover action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.hover({ timeout: ctx.timeoutMs });
        actualResult = `Hovered over "${target.description}"`;
        break;
      }

      case 'focus': {
        if (!target) throw new Error('focus action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.focus({ timeout: ctx.timeoutMs });
        actualResult = `Focused "${target.description}"`;
        break;
      }

      case 'scroll_to': {
        if (!target) throw new Error('scroll_to action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements, {
          requireVisible: false,
        });
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.scrollIntoViewIfNeeded({ timeout: ctx.timeoutMs });
        actualResult = `Scrolled to "${target.description}"`;
        break;
      }

      case 'wait_for_element': {
        if (!target) throw new Error('wait_for_element action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements, {
          requireVisible: false,
        });
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        await resolved.locator.waitFor({ state: 'visible', timeout: ctx.timeoutMs });
        actualResult = `Element "${target.description}" became visible`;
        break;
      }

      case 'wait_for_navigation': {
        await ctx.page.waitForLoadState('load', { timeout: ctx.timeoutMs });
        await ctx.browserManager.waitForPageStable(ctx.page);
        actualResult = `Navigation settled at ${ctx.page.url()}`;
        shouldReExplore = true;
        break;
      }

      case 'submit': {
        if (!target) throw new Error('submit action missing target');
        const resolved = await resolveTargetLocator(ctx.page, target, currentElements);
        strategyUsed = resolved.strategyUsed;
        attemptedStrategies = resolved.attemptedStrategies;
        const tag = await resolved.locator.evaluate((el) => el.tagName.toLowerCase());
        if (tag === 'form') {
          await resolved.locator.evaluate((el) => {
            if (el instanceof HTMLFormElement) {
              if (typeof el.requestSubmit === 'function') {
                el.requestSubmit();
              } else {
                el.submit();
              }
            }
          });
        } else {
          await resolved.locator.click({ timeout: ctx.timeoutMs });
        }
        await ctx.browserManager.waitForPageStable(ctx.page);
        actualResult = `Submitted "${target.description}"`;
        shouldReExplore = true;
        break;
      }

      case 'assert': {
        if (!step.assertion) throw new Error('assert action missing assertion');
        let resolvedAssertion: StepAssertion = step.assertion;
        if (
          resolvedAssertion.type === 'input_value' &&
          !resolvedAssertion.target &&
          !ctx.overrideTarget
        ) {
          const fallback = resolveInputValueFallbackTarget(
            step,
            ctx,
            currentElements
          );
          if (fallback) {
            resolvedAssertion = { ...resolvedAssertion, target: fallback };
          }
        }
        const effectiveAssertion: StepAssertion = ctx.overrideTarget
          ? { ...resolvedAssertion, target: ctx.overrideTarget }
          : resolvedAssertion;
        const assertRes = await runAssertion(
          ctx.page,
          effectiveAssertion,
          currentElements,
          ctx.timeoutMs
        );
        actualResult = assertRes.actualResult;
        strategyUsed = assertRes.strategyUsed;
        attemptedStrategies = assertRes.attemptedStrategies;
        break;
      }
    }

    if (shouldReExplore) {
      const refreshed = await inspectPage(ctx.page, 0, ctx.telemetry, 0);
      currentElements = refreshed.elements;
    }

    return {
      result: {
        stepNumber: step.stepNumber,
        action: step.action,
        targetSummary,
        input: step.input,
        expectedResult: step.expectedResult,
        actualResult,
        status: 'passed',
        durationMs: Date.now() - stepStart,
        resolvedStrategy: strategyUsed,
        attemptedStrategies,
      },
      updatedElements: currentElements,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (err instanceof LocatorResolutionError) {
      attemptedStrategies = err.attemptedStrategies;
    }
    return {
      result: {
        stepNumber: step.stepNumber,
        action: step.action,
        targetSummary,
        input: step.input,
        expectedResult: step.expectedResult,
        actualResult: `Failed: ${errMsg}`,
        status: 'failed',
        errorMessage: errMsg,
        durationMs: Date.now() - stepStart,
        resolvedStrategy: strategyUsed,
        attemptedStrategies,
      },
      updatedElements: currentElements,
    };
  }
}
