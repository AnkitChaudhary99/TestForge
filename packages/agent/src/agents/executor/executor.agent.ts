import { chromium, type Browser } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

import { validateWebsiteUrl } from "../../browser/url-safety.js";

import type {
  TestCase,
  TestPlan,
  TestStep,
} from "../../schemas/test-plan.schema.js";

export interface StepExecutionResult {
  step: TestStep;
  passed: boolean;
  message: string;
}

export interface TestCaseExecutionResult {
  testCaseId: string;
  testCaseName: string;
  status: "passed" | "failed";
  steps: StepExecutionResult[];
  screenshot?: string;
  error?: string;
}

export interface TestExecutionResult {
  success: boolean;
  websiteUrl: string;
  totalTests: number;
  passed: number;
  failed: number;
  results: TestCaseExecutionResult[];
}

async function executeStep(
  page: import("playwright").Page,
  step: TestStep
): Promise<StepExecutionResult> {
  try {
    switch (step.type) {
      case "assert_title": {
        const actualTitle = await page.title();

        const passed = actualTitle
          .toLowerCase()
          .includes(step.expected.toLowerCase());

        return {
          step,
          passed,
          message: passed
            ? `Page title contains "${step.expected}".`
            : `Expected title to contain "${step.expected}", but received "${actualTitle}".`,
        };
      }

      case "assert_input_exists": {
        const exists = await page.locator("input").evaluateAll(
          (elements, expectedName) =>
            elements.some((element) => {
              const input = element as HTMLInputElement;

              return (
                input.name === expectedName ||
                input.id === expectedName
              );
            }),
          step.name
        );

        return {
          step,
          passed: exists,
          message: exists
            ? `Input "${step.name}" exists.`
            : `Input "${step.name}" was not found.`,
        };
      }

      case "assert_button_exists": {
        const exists = await page
          .locator(
            'button, input[type="button"], input[type="submit"], input[type="reset"]'
          )
          .evaluateAll((elements, expectedText) =>
            elements.some((element) => {
              const text =
                element instanceof HTMLInputElement
                  ? element.value
                  : element.textContent || "";

              return (
                text.trim().toLowerCase() ===
                String(expectedText).trim().toLowerCase()
              );
            }),
            step.text
          );

        return {
          step,
          passed: exists,
          message: exists
            ? `Button "${step.text}" exists.`
            : `Button "${step.text}" was not found.`,
        };
      }
    }
  } catch (error) {
    return {
      step,
      passed: false,
      message:
        error instanceof Error
          ? error.message
          : "Unknown step execution error.",
    };
  }
}

async function executeTestCase(
  browser: Browser,
  targetUrl: string,
  testCase: TestCase
): Promise<TestCaseExecutionResult> {
  const context = await browser.newContext({
    viewport: {
      width: 1366,
      height: 768,
    },
    serviceWorkers: "block",
  });

  const page = await context.newPage();

  page.setDefaultTimeout(10000);

  const stepResults: StepExecutionResult[] = [];

  try {
    // Apply URL validation to browser requests.
    await page.route("**/*", async (route) => {
      try {
        await validateWebsiteUrl(route.request().url());
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });

    console.log(`\nExecuting: ${testCase.name}`);

    await page.goto(targetUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    // Execute each validated test step.
    for (const step of testCase.steps) {
      const result = await executeStep(page, step);

      stepResults.push(result);

      console.log(
        `${result.passed ? "PASS" : "FAIL"}: ${result.message}`
      );

      // Stop this test case after its first failed step.
      if (!result.passed) {
        break;
      }
    }

    const passed =
      stepResults.length === testCase.steps.length &&
      stepResults.every((result) => result.passed);

    let screenshot: string | undefined;

    if (!passed) {
      const screenshotDirectory = path.resolve(
        process.cwd(),
        "storage",
        "screenshots"
      );

      await fs.mkdir(screenshotDirectory, {
        recursive: true,
      });

      const safeId = testCase.id.replace(/[^a-zA-Z0-9_-]/g, "_");

      screenshot = path.join(
        screenshotDirectory,
        `${safeId}-${Date.now()}.png`
      );

      await page.screenshot({
        path: screenshot,
        fullPage: true,
      });

      console.log(`Failure screenshot saved: ${screenshot}`);
    }

    return {
      testCaseId: testCase.id,
      testCaseName: testCase.name,
      status: passed ? "passed" : "failed",
      steps: stepResults,
      screenshot,
    };
  } catch (error) {
    let screenshot: string | undefined;

    try {
      const screenshotDirectory = path.resolve(
        process.cwd(),
        "storage",
        "screenshots"
      );

      await fs.mkdir(screenshotDirectory, {
        recursive: true,
      });

      const safeId = testCase.id.replace(/[^a-zA-Z0-9_-]/g, "_");

      screenshot = path.join(
        screenshotDirectory,
        `${safeId}-${Date.now()}.png`
      );

      await page.screenshot({
        path: screenshot,
        fullPage: true,
      });
    } catch {
      screenshot = undefined;
    }

    return {
      testCaseId: testCase.id,
      testCaseName: testCase.name,
      status: "failed",
      steps: stepResults,
      screenshot,
      error:
        error instanceof Error
          ? error.message
          : "Unknown test execution error.",
    };
  } finally {
    await context.close();
  }
}

export async function executeTestPlan(
  targetUrl: string,
  testPlan: TestPlan
): Promise<TestExecutionResult> {
  const validatedUrl = await validateWebsiteUrl(targetUrl);

  const browser = await chromium.launch({
    headless: true,
  });

  try {
    const results: TestCaseExecutionResult[] = [];

    console.log("\nStarting TestForge Executor Agent...\n");

    for (const testCase of testPlan.testCases) {
      const result = await executeTestCase(
        browser,
        validatedUrl.href,
        testCase
      );

      results.push(result);
    }

    const passed = results.filter(
      (result) => result.status === "passed"
    ).length;

    const failed = results.filter(
      (result) => result.status === "failed"
    ).length;

    return {
      success: failed === 0,
      websiteUrl: validatedUrl.href,
      totalTests: results.length,
      passed,
      failed,
      results,
    };
  } finally {
    await browser.close();
  }
}