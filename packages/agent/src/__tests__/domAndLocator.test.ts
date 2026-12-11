import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BrowserManager,
  inspectPage,
  LocatorResolutionError,
  resolveTargetLocator,
} from '../index.js';

describe('Playwright BrowserManager, DomInspector & Semantic LocatorResolver', () => {
  let server: http.Server;
  let baseUrl: string;
  let storageDir: string;

  beforeAll(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-dom-'));
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
      <html>
        <head><title>Semantic Test App</title></head>
        <body>
          <nav aria-label="Primary">
            <a href="/about">About</a>
          </nav>
          <style>
            .row-delete { display: none; }
            li:hover .row-delete { display: inline-block; }
          </style>
          <main>
            <h1>Task Board</h1>
            <form id="task-form">
              <label for="task-input">New Task Title</label>
              <input id="task-input" type="text" placeholder="Enter task..." required />
              <button type="submit" data-testid="add-task-btn">Add Task</button>
            </form>
            <ul id="task-list"></ul>
          </main>
          <script>
            document.getElementById('task-form').addEventListener('submit', (e) => {
              e.preventDefault();
              const input = document.getElementById('task-input');
              if (!input.value.trim()) return;
              const title = input.value.trim();
              const li = document.createElement('li');
              const cb = document.createElement('input');
              cb.type = 'checkbox';
              cb.setAttribute('aria-label', 'Complete ' + title);
              const span = document.createElement('label');
              span.setAttribute('data-testid', 'row-title');
              span.textContent = title;
              const del = document.createElement('button');
              del.type = 'button';
              del.className = 'row-delete';
              del.setAttribute('aria-label', 'Delete');
              del.textContent = '×';
              del.addEventListener('click', () => li.remove());
              li.appendChild(cb);
              li.appendChild(document.createTextNode(' '));
              li.appendChild(span);
              li.appendChild(document.createTextNode(' '));
              li.appendChild(del);
              document.getElementById('task-list').appendChild(li);
              input.value = '';
            });
          </script>
        </body>
      </html>`);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('discovers semantic elements, resolves locators, and detects dynamic DOM updates', async () => {
    const origin = new URL(baseUrl).origin;
    const manager = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 10000,
      targetOrigin: origin,
      allowLocalTargets: true,
      storageDir,
    });

    const { context, page, telemetry } = await manager.createIsolatedContext();
    try {
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await manager.waitForPageStable(page);

      const initial = await inspectPage(page, 0, telemetry, 50);
      expect(initial.title).toBe('Semantic Test App');

      const inputEl = initial.elements.find(
        (e) => e.label === 'New Task Title'
      );
      const btnEl = initial.elements.find(
        (e) => e.testId === 'add-task-btn'
      );
      expect(inputEl).toBeDefined();
      expect(btnEl).toBeDefined();
      expect(inputEl?.locators.some((l) => l.strategy === 'label')).toBe(true);

      const resolvedInput = await resolveTargetLocator(
        page,
        { label: 'New Task Title', description: 'Task title field' },
        initial.elements
      );
      expect(resolvedInput.strategyUsed).toContain('label');
      await resolvedInput.locator.fill('Write integration tests');

      const resolvedBtn = await resolveTargetLocator(
        page,
        { role: 'button', accessibleName: 'Add Task', description: 'Add button' },
        initial.elements
      );
      await resolvedBtn.locator.click();

      // Re-explore after dynamic DOM mutation
      const updated = await inspectPage(page, 0, telemetry, 10);
      expect(updated.metadata.domHash).not.toBe(initial.metadata.domHash);

      const dynamicCheckbox = updated.elements.find(
        (e) => e.accessibleName === 'Complete Write integration tests'
      );
      expect(dynamicCheckbox).toBeDefined();
      expect(dynamicCheckbox?.elementType).toBe('checkbox');

      // Hover-revealed delete button must be captured with its actual aria-label "Delete"
      const deleteBtn = updated.elements.find(
        (e) => e.role === 'button' && e.accessibleName === 'Delete'
      );
      expect(deleteBtn).toBeDefined();
      expect(deleteBtn?.revealOnHover).toBe(true);
      expect(deleteBtn?.containerText).toContain('Write integration tests');
    } finally {
      await context.close();
      await manager.close();
    }
  });

  it('scopes nested controls by containerText, rejects ambiguous matches, and resolves hover-revealed buttons', async () => {
    const origin = new URL(baseUrl).origin;
    const manager = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 10000,
      targetOrigin: origin,
      allowLocalTargets: true,
      storageDir,
    });

    const { context, page, telemetry } = await manager.createIsolatedContext();
    try {
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await manager.waitForPageStable(page);

      const initial = await inspectPage(page, 0, telemetry, 20);
      const input = await resolveTargetLocator(
        page,
        { label: 'New Task Title', description: 'New task input' },
        initial.elements
      );
      const addBtn = await resolveTargetLocator(
        page,
        { role: 'button', accessibleName: 'Add Task', description: 'Add button' },
        initial.elements
      );

      // Add two separate tasks
      await input.locator.fill('First Task');
      await addBtn.locator.click();
      await input.locator.fill('Second Task');
      await addBtn.locator.click();

      const updated = await inspectPage(page, 0, telemetry, 20);

      // Natural-language target without explicit role/label resolves nested checkbox inside "Second Task"
      const secondCb = await resolveTargetLocator(
        page,
        { description: 'Toggle checkbox for Second Task' },
        updated.elements
      );
      await secondCb.locator.check();
      expect(await secondCb.locator.isChecked()).toBe(true);

      // Ambiguity protection: two visible checkboxes exist -> generic role=checkbox without containerText must fail!
      await expect(
        resolveTargetLocator(
          page,
          { role: 'checkbox', description: 'Any checkbox' },
          updated.elements
        )
      ).rejects.toThrow(LocatorResolutionError);

      // Hover-revealed Delete button scoped to "Second Task" resolves and deletes ONLY "Second Task"
      const delSecond = await resolveTargetLocator(
        page,
        {
          role: 'button',
          accessibleName: 'Delete',
          containerText: 'Second Task',
          description: 'Delete Second Task',
        },
        updated.elements
      );
      await delSecond.locator.click();

      expect(await page.getByText('Second Task').count()).toBe(0);
      expect(await page.getByText('First Task').count()).toBe(1);

      // Static label vs editable textbox check:
      const labelEl = updated.elements.find((e) => e.testId === 'row-title');
      const inputEl = updated.elements.find((e) => e.label === 'New Task Title');
      expect(labelEl?.elementType).toBe('static_label');
      expect(labelEl?.isEditable).toBe(false);
      expect(labelEl?.locators[0]?.strategy).toBe('testid');
      expect(inputEl?.isEditable).toBe(true);

      // Requesting role="textbox" for static text must NOT resolve the static label
      await expect(
        resolveTargetLocator(
          page,
          { role: 'textbox', accessibleName: 'First Task', description: 'Textbox for First Task' },
          updated.elements
        )
      ).rejects.toThrow(LocatorResolutionError);

      // Static label with testId resolves via testid cleanly
      const resolvedLabel = await resolveTargetLocator(
        page,
        { testId: 'row-title', containerText: 'First Task', description: 'First Task title label' },
        updated.elements
      );
      expect(resolvedLabel.strategyUsed).toContain('testid(row-title)');
    } finally {
      await context.close();
      await manager.close();
    }
  });
});
