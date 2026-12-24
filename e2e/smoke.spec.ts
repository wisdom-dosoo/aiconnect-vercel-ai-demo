// Smoke tests of the built page with no wallet installed: the heading and question box are there,
// the protocol, language and tool pickers answer, Arabic lays the page out right to left, the MCP
// mode reveals its server address, and the wire inspector opens.

import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  // The pickers answer only once React has hydrated over the server-rendered page.
  await page.waitForLoadState('networkidle');
});

test('the bookshop chat loads with its question box and connect step', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Bookshop assistant' })).toBeVisible();
  await expect(page.getByLabel('Ask a question')).toBeVisible();
  await expect(page.getByRole('button', { name: /connect/i }).first()).toBeVisible();
});

test('the protocol picker marks one protocol pressed and moves the mark', async ({ page }) => {
  const anthropic = page.getByRole('button', { name: 'Anthropic protocol' });
  await expect(anthropic).toHaveAttribute('aria-pressed', 'false');
  await anthropic.click();
  await expect(anthropic).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'OpenAI protocol' })).toHaveAttribute('aria-pressed', 'false');
});

test('Arabic lays the page out right to left, and English back', async ({ page }) => {
  await page.getByRole('button', { name: 'العربية' }).click();
  await expect(page.locator('main')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('main')).toHaveAttribute('lang', 'ar');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('main')).toHaveAttribute('dir', 'ltr');
});

test('MCP mode reveals the server address, and in-page mode hides it', async ({ page }) => {
  await page.getByRole('button', { name: 'MCP server' }).click();
  await expect(page.getByLabel('MCP server address')).toBeVisible();
  await page.getByRole('button', { name: 'In this page' }).click();
  await expect(page.getByLabel('MCP server address')).toBeHidden();
});

test('the wire inspector opens and closes', async ({ page }) => {
  const toggle = page.getByRole('button', { name: /Wire inspector/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('pre.wire')).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('an attachment can be chosen and removed before sending', async ({ page }) => {
  await page.getByLabel('Attach image, PDF or text files').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('a calm book, please'),
  });
  await expect(page.getByRole('button', { name: 'Remove notes.txt' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove notes.txt' }).click();
  await expect(page.getByRole('button', { name: 'Remove notes.txt' })).toBeHidden();
});
