import type {
  StepAssertion,
  TestCaseDefinition,
  TestCompletenessStatus,
  TestStepDefinition,
} from '@testforge/shared';

export interface CompletenessValidationResult {
  completenessStatus: TestCompletenessStatus;
  issues: string[];
}

const GENERIC_CHROME_TERMS = new Set([
  'products',
  'product',
  'category',
  'categories',
  'search',
  'menu',
  'home',
  'shop',
  'results',
  'filter',
  'filters',
  'all',
  'submit',
  'go',
  'brands',
  'features',
  'header',
  'footer',
  'login',
  'signup',
]);

function isSubmitStep(step: TestStepDefinition): boolean {
  if (step.action === 'submit') return true;
  if (step.action === 'press' && step.key?.toLowerCase() === 'enter') return true;
  if (step.action === 'click') {
    const desc = `${step.description} ${step.target?.description ?? ''} ${
      step.target?.accessibleName ?? ''
    } ${step.target?.text ?? ''} ${step.target?.testId ?? ''} ${
      step.target?.cssFallback ?? ''
    }`.toLowerCase();
    return /\b(submit|send|save|login|log in|sign in|sign up|signup|register|create|confirm|post|apply)\b/.test(
      desc
    );
  }
  return false;
}

function isSearchFillStep(step: TestStepDefinition): boolean {
  if (step.action === 'fill') {
    if (step.target?.role === 'searchbox') return true;
    const desc = `${step.description} ${step.target?.description ?? ''} ${
      step.target?.placeholder ?? ''
    } ${step.target?.label ?? ''}`.toLowerCase();
    return /\b(search|searchbox|filter|query|find|lookup)\b/.test(desc);
  }
  return false;
}

function isSearchTriggerAction(step: TestStepDefinition): boolean {
  if (step.action === 'submit') return true;
  if (step.action === 'press' && step.key?.toLowerCase() === 'enter') return true;
  if (step.action === 'click') {
    const desc = `${step.description} ${step.target?.description ?? ''} ${
      step.target?.accessibleName ?? ''
    } ${step.target?.text ?? ''} ${step.target?.testId ?? ''} ${
      step.target?.cssFallback ?? ''
    }`.toLowerCase();
    return /\b(search|find|lookup|submit|go|apply|filter)\b/.test(desc);
  }
  return false;
}

function isWeakGenericSearchAssertion(
  assertion: StepAssertion,
  searchQueries: string[]
): boolean {
  if (
    assertion.type === 'url_matches' ||
    assertion.type === 'element_count' ||
    assertion.type === 'text_not_visible' ||
    assertion.type === 'element_not_visible'
  ) {
    return false;
  }

  const candidateText = (
    assertion.expectedValue ||
    assertion.target?.text ||
    assertion.target?.accessibleName ||
    ''
  )
    .trim()
    .toLowerCase();

  if (!candidateText) {
    return assertion.type === 'element_visible' || assertion.type === 'element_exists';
  }

  for (const q of searchQueries) {
    const tokens = q
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    if (tokens.some((t) => candidateText.includes(t))) {
      return false;
    }
  }

  if (
    /\b(no\s+(?:results|products|items|matches)|0\s+results|nothing\s+found|not\s+found|empty|searched\s+products|results\s+for)\b/i.test(
      candidateText
    )
  ) {
    return false;
  }

  if (GENERIC_CHROME_TERMS.has(candidateText)) {
    return true;
  }

  return false;
}

/**
 * Deterministic alignment gate checking whether a test case's stated objective
 * matches its generated setup/main steps and assertions.
 */
export function validateTestCaseCompleteness(
  tc: TestCaseDefinition
): CompletenessValidationResult {
  const issues: string[] = [];
  let status: TestCompletenessStatus = 'complete';

  const steps = tc.steps ?? [];
  const allExecutionSteps = [...(tc.setupSteps ?? []), ...steps];
  const assertions = steps.filter(
    (s) => s.action === 'assert' && Boolean(s.assertion)
  );
  const objectiveText = `${tc.name} ${tc.description} ${tc.expectedOutcome}`;

  const markStatus = (next: TestCompletenessStatus) => {
    if (status === 'incomplete_test_specification') return;
    if (next === 'incomplete_test_specification' || status === 'complete') {
      status = next;
    }
  };

  // 1. Verification tests must include at least one assertion unless explicitly action-only
  if (assertions.length === 0 && !tc.allowActionOnly) {
    issues.push(
      'Test case contains no assertions to verify its stated objective.'
    );
    markStatus('incomplete_test_specification');
  }

  // 2. Form submission vs input-field / UI-display verification distinction
  const isUiDisplayOnly =
    tc.testType !== 'form_submission' &&
    /\b(elements are displayed|elements are visible|page loads|displays? header)\b/i.test(
      tc.name
    ) &&
    !/\b(submit|submission|send message|post comment|save form)\b/i.test(
      tc.name
    );
  const isFieldVerificationOnly =
    tc.testType === 'form_field_verification' ||
    isUiDisplayOnly ||
    /\b(input fields|field visibility|fields only|without submitting|verify.*inputs)\b/i.test(
      objectiveText
    );
  const claimsSubmission =
    !isFieldVerificationOnly &&
    (tc.testType === 'form_submission' ||
      (/\b(submit|submission|send message|contact us|contact form|register|sign up|signup|log in|login|create account|post comment|save form)\b/i.test(
        objectiveText
      ) &&
        !/\b(empty|validation|invalid)\b/i.test(objectiveText)));

  if (claimsSubmission) {
    const submitIndex = steps.findIndex(isSubmitStep);
    if (submitIndex === -1) {
      issues.push(
        'Test objective claims form submission, but steps do not include a submit action or submit-button click.'
      );
      markStatus('incomplete_test_specification');
    } else {
      const postSubmitAssertions = steps
        .slice(submitIndex + 1)
        .filter((s) => s.action === 'assert' && Boolean(s.assertion));
      if (postSubmitAssertions.length === 0) {
        issues.push(
          'Test submits a form without any post-submission assertion verifying a confirmation message, redirect, reset, or validation outcome.'
        );
        markStatus('incomplete_test_specification');
      }
    }
  }

  // 3. Search objective completeness & generic assertion check
  const claimsSearch =
    (tc.testType === 'search' || /\b(search|find product|query|lookup)\b/i.test(objectiveText)) &&
    !/\b(search input|search field|search bar)\s+(is\s+)?visible\b/i.test(
      objectiveText
    );

  if (claimsSearch) {
    const searchFillIdx = steps.findIndex(isSearchFillStep);
    const searchQueries = steps
      .filter((s) => isSearchFillStep(s) && s.input)
      .map((s) => s.input!.trim())
      .filter(Boolean);

    if (searchFillIdx === -1) {
      issues.push(
        'Search test objective does not include filling a search query.'
      );
      markStatus('incomplete_test_specification');
    } else {
      const triggerIdx = steps.findIndex(
        (s, idx) => idx > searchFillIdx && isSearchTriggerAction(s)
      );
      const afterActionIdx = triggerIdx !== -1 ? triggerIdx : searchFillIdx;
      const postSearchAssertions = steps
        .slice(afterActionIdx + 1)
        .filter((s) => s.action === 'assert' && Boolean(s.assertion));

      const hasLiveFilterResultAssertion =
        triggerIdx === -1 &&
        postSearchAssertions.some(
          (s) =>
            !isWeakGenericSearchAssertion(s.assertion!, searchQueries) &&
            [
              'element_visible',
              'text_visible',
              'element_not_visible',
              'text_not_visible',
              'element_hidden',
              'element_count',
              'url_matches',
            ].includes(s.assertion!.type)
        );

      if (triggerIdx === -1 && !hasLiveFilterResultAssertion) {
        issues.push(
          'Search test fills a search input without triggering the search (submit button click, Enter key press, or live-filter result visibility assertions).'
        );
        markStatus('incomplete_test_specification');
      } else if (postSearchAssertions.length === 0) {
        issues.push(
          'Search test executes a search without verifying resulting query state, matching results, or empty-results feedback.'
        );
        markStatus('incomplete_test_specification');
      } else if (
        postSearchAssertions.every((s) =>
          isWeakGenericSearchAssertion(s.assertion!, searchQueries)
        )
      ) {
        issues.push(
          'Search test relies only on generic static page chrome assertions (such as "Category" or "Products") that do not verify search query results.'
        );
        markStatus('weak_assertion');
      }
    }
  }

  // 4. Deletion objective check (deletion tests must remove an item and assert absence/count=0)
  const claimsDeletion =
    /\b(delete|remove)\b/i.test(tc.name) &&
    !/\b(precondition|unmet|nonexistent|phantom|recover)\b/i.test(objectiveText);
  if (claimsDeletion) {
    const deleteActionIdx = steps.findIndex(
      (s) =>
        s.action === 'click' ||
        (s.action === 'press' && Boolean(s.key)) ||
        s.action === 'submit'
    );
    const hasRemovalAssertion = steps.some(
      (s, idx) =>
        idx > deleteActionIdx &&
        s.action === 'assert' &&
        (s.assertion?.type === 'text_not_visible' ||
          s.assertion?.type === 'element_not_visible' ||
          (s.assertion?.type === 'element_count' &&
            s.assertion.expectedCount === 0))
    );
    if (deleteActionIdx === -1 || !hasRemovalAssertion) {
      issues.push(
        'Deletion objective must execute a delete/remove action and assert element absence (text_not_visible, element_not_visible, or element_count=0).'
      );
      markStatus('incomplete_test_specification');
    }
  }

  // 5. Navigation objective check (skip for initial seed-page smoke / content verification tests)
  const claimsNavigation =
    tc.testType !== 'smoke' &&
    tc.testType !== 'content_verification' &&
    (tc.testType === 'navigation' ||
      /\b(navigate to|open .* page|redirect to|go to .* page)\b/i.test(tc.name));
  if (claimsNavigation) {
    const navActionIdx = allExecutionSteps.findIndex(
      (s) => s.action === 'navigate' || s.action === 'click'
    );
    const hasNavAssertion = steps.some(
      (s) =>
        s.action === 'assert' &&
        (s.assertion?.type === 'url_matches' ||
          s.assertion?.type === 'page_title' ||
          s.assertion?.type === 'text_visible' ||
          s.assertion?.type === 'element_visible')
    );
    if (navActionIdx === -1 || !hasNavAssertion) {
      issues.push(
        'Navigation objective must perform a navigation/link click and verify resulting URL, page title, or destination content.'
      );
      markStatus('incomplete_test_specification');
    }
  }

  // 6. Element-state objective consistency (never infer enabled/editable from visible)
  const assertionTypes = new Set(assertions.map((s) => s.assertion!.type));

  if (
    /\benabled\b/i.test(objectiveText) &&
    !/\bdisabled\b/i.test(objectiveText) &&
    !assertionTypes.has('element_enabled') &&
    !assertionTypes.has('element_interactable')
  ) {
    issues.push(
      'Test claims to verify enabled state, but lacks an element_enabled or element_interactable assertion (visibility alone does not prove enabled state).'
    );
    markStatus('incomplete_test_specification');
  }

  if (
    /\bdisabled\b/i.test(objectiveText) &&
    !assertionTypes.has('element_disabled')
  ) {
    issues.push(
      'Test claims to verify disabled state, but lacks an element_disabled assertion.'
    );
    markStatus('incomplete_test_specification');
  }

  if (
    /\beditable\b/i.test(objectiveText) &&
    !assertionTypes.has('element_editable')
  ) {
    issues.push(
      'Test claims to verify editable state, but lacks an element_editable assertion.'
    );
    markStatus('incomplete_test_specification');
  }

  if (
    /\bread-?only\b/i.test(objectiveText) &&
    !assertionTypes.has('element_readonly')
  ) {
    issues.push(
      'Test claims to verify read-only state, but lacks an element_readonly assertion.'
    );
    markStatus('incomplete_test_specification');
  }

  if (
    /\b(interactable|clickable)\b/i.test(objectiveText) &&
    !assertionTypes.has('element_interactable') &&
    !(
      assertionTypes.has('element_visible') &&
      assertionTypes.has('element_enabled')
    )
  ) {
    issues.push(
      'Test claims to verify interactable/clickable state, but lacks element_interactable (or both element_visible and element_enabled).'
    );
    markStatus('incomplete_test_specification');
  }

  return { completenessStatus: status, issues };
}
