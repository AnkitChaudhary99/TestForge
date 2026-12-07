import { chromium } from "playwright";

import { validateWebsiteUrl } from "../../browser/url-safety.js";

export interface ExploredLink {
  text: string;
  href: string;
}

export interface ExploredButton {
  text: string;
  type: string;
}

export interface ExploredInput {
  name: string;
  type: string;
  placeholder: string;
  required: boolean;
  disabled: boolean;
}

export interface ExploredForm {
  action: string;
  method: string;
}

export interface WebsiteExplorationResult {
  success: boolean;
  url: string;
  title: string;
  description: string;
  links: ExploredLink[];
  buttons: ExploredButton[];
  inputs: ExploredInput[];
  forms: ExploredForm[];
  error?: string;
}

export async function exploreWebsite(
  targetUrl: string
): Promise<WebsiteExplorationResult> {
  let browser;

  try {
    const validatedUrl = await validateWebsiteUrl(targetUrl);

    browser = await chromium.launch({
      headless: true,
    });

    const context = await browser.newContext({
      viewport: {
        width: 1366,
        height: 768,
      },
      serviceWorkers: "block",
    });

    const page = await context.newPage();

    page.setDefaultTimeout(10000);

    // Validate navigation and resource requests.
    await page.route("**/*", async (route) => {
      try {
        await validateWebsiteUrl(route.request().url());
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });

    console.log(`Exploring website: ${validatedUrl.href}`);

    await page.goto(validatedUrl.href, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    const title = await page.title();

    const description = await page
      .locator('meta[name="description"]')
      .getAttribute("content")
      .catch(() => null);

    // Discover links.
    const links = await page.locator("a[href]").evaluateAll((elements) =>
      elements.slice(0, 100).map((element) => {
        const anchor = element as HTMLAnchorElement;

        return {
          text: anchor.innerText.trim().slice(0, 200),
          href: anchor.href,
        };
      })
    );

    // Discover buttons and submit/button inputs.
    const buttons = await page
      .locator(
        'button, input[type="button"], input[type="submit"], input[type="reset"]'
      )
      .evaluateAll((elements) =>
        elements.slice(0, 100).map((element) => {
          if (element instanceof HTMLInputElement) {
            return {
              text: element.value || element.name || "",
              type: element.type,
            };
          }

          const button = element as HTMLButtonElement;

          return {
            text: button.innerText.trim().slice(0, 200),
            type: button.type || "button",
          };
        })
      );

    // Discover input fields.
    // Password fields are included as metadata only.
    // Their actual values are never collected.
    const inputs = await page.locator("input").evaluateAll((elements) =>
      elements
        .filter((element) => {
          const input = element as HTMLInputElement;

          return !["hidden", "file", "submit", "button", "reset"].includes(
            input.type
          );
        })
        .slice(0, 100)
        .map((element) => {
          const input = element as HTMLInputElement;

          return {
            name: input.name || input.id || "",
            type: input.type || "text",
            placeholder: input.placeholder || "",
            required: input.required,
            disabled: input.disabled,
          };
        })
    );

    // Discover forms.
    const forms = await page.locator("form").evaluateAll((elements) =>
      elements.slice(0, 50).map((element) => {
        const form = element as HTMLFormElement;

        return {
          action: form.action,
          method: form.method.toUpperCase(),
        };
      })
    );

    const result: WebsiteExplorationResult = {
      success: true,
      url: page.url(),
      title,
      description: description || "",
      links,
      buttons,
      inputs,
      forms,
    };

    await context.close();

    return result;
  } catch (error) {
    return {
      success: false,
      url: targetUrl,
      title: "",
      description: "",
      links: [],
      buttons: [],
      inputs: [],
      forms: [],
      error:
        error instanceof Error
          ? error.message
          : "Unknown website exploration error.",
    };
  } finally {
    await browser?.close();
  }
}