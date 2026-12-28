import { test, expect } from '@playwright/test';

test('Register -> Create/Join Room -> Send Message -> Draw Whiteboard', async ({ page }) => {
  const uniqueId = Date.now();
  const username = `e2e_${uniqueId}`;
  const email = `e2e_${uniqueId}@example.com`;
  const roomName = `e2e-room-${uniqueId}`;

  // 1. Register a new user
  await page.goto('/register');
  await page.getByPlaceholder(/username/i).fill(username);
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill('password123');
  await page.getByRole('button', { name: /create account|register|sign up/i }).click();

  await expect(page).toHaveURL(/\/lobby/);

  // 2. Create & Join a Room
  await page.getByRole('button', { name: /\+ create room|new room/i }).click();
  await page.getByPlaceholder(/room name/i).fill(roomName);
  await page.getByRole('button', { name: /^create room$/i }).click();

  await expect(page).toHaveURL(/\/chat\//);

  // 3. Send a Message
  const input = page.getByPlaceholder(/type a message/i);
  await input.fill('Hello from Playwright E2E!');
  await input.press('Enter');
  await expect(page.getByText('Hello from Playwright E2E!')).toBeVisible();

  // 4. Switch to Whiteboard and draw a stroke
  await page.getByRole('button', { name: /whiteboard/i }).click();
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();

  const box = await canvas.boundingBox();
  if (box) {
    await page.mouse.move(box.x + 50, box.y + 50);
    await page.mouse.down();
    await page.mouse.move(box.x + 150, box.y + 120);
    await page.mouse.up();
  }
});
