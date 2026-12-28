import { test, expect } from '@playwright/test';

test('Register -> Create/Join Room -> Send Message -> Draw Whiteboard', async ({ page, browser }) => {
  const uniqueId = Date.now();
  const username = `e2e_${uniqueId}`;
  const email = `e2e_${uniqueId}@example.com`;
  const roomName = `e2e-room-${uniqueId}`;

  // 1. Register a new user
  await page.goto('/register');
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill('password123');
  await page.getByRole('button', { name: /create account|register|sign up/i }).click();

  await expect(page).toHaveURL(/\/lobby/);

  // 2. Create & Join a Room
  await page.getByRole('button', { name: /^create room$/i }).first().click();
  await page.getByPlaceholder(/general, dev-talk/i).fill(roomName);
  await page.getByRole('dialog').getByRole('button', { name: /^create room$/i }).click();

  await expect(page).toHaveURL(/\/chat\//);

  // 3. Send a Message
  const input = page.getByPlaceholder(/type a message/i);
  await input.fill('Hello from Playwright E2E!');
  await input.press('Enter');
  await expect(page.getByText('Hello from Playwright E2E!')).toBeVisible();

  // 3b. Send an image attachment: uploaded by id, rendered from a signed, expiring URL
  const onePixelPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  await page.locator('input[type="file"]').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: onePixelPng });
  await input.press('Enter');
  const attachment = page.getByRole('img', { name: 'pixel.png' });
  await expect(attachment).toBeVisible();
  await expect(attachment).toHaveAttribute('src', /\/files\/[a-f0-9]{24}\?exp=\d+&sig=/);
  // The browser actually decoded it (cross-origin headers on /files allow rendering).
  await expect.poll(() => attachment.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

  // 4. A second user joins the room and watches the whiteboard
  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  await viewer.goto('/register');
  await viewer.locator('input[name="username"]').fill(`${username}_v`);
  await viewer.locator('input[name="email"]').fill(`v_${email}`);
  await viewer.locator('input[name="password"]').fill('password123');
  await viewer.getByRole('button', { name: /create account|register|sign up/i }).click();
  await expect(viewer).toHaveURL(/\/lobby/);
  await viewer.getByRole('button', { name: new RegExp(roomName) }).click();
  await expect(viewer).toHaveURL(/\/chat\//);
  await viewer.getByRole('button', { name: /whiteboard/i }).click();
  const viewerCanvas = viewer.locator('canvas').first();
  await expect(viewerCanvas).toBeVisible();

  // Count painted pixels on a canvas.
  const paintedPixels = (locator) =>
    locator.evaluate((c) => {
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n++;
      return n;
    });
  const before = await paintedPixels(viewerCanvas);

  // 5. The creator draws; the stroke must pass server validation and reach the viewer
  await page.getByRole('button', { name: /whiteboard/i }).click();
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 120, { steps: 10 });
  await page.mouse.up();

  await expect.poll(() => paintedPixels(viewerCanvas), { timeout: 5000 }).toBeGreaterThan(before);

  // Only the room creator sees "Clear board".
  await expect(page.getByTitle('Clear board')).toBeVisible();
  await expect(viewer.getByTitle('Clear board')).toHaveCount(0);

  await viewerContext.close();
});

test('Session survives reload without stored tokens, unread badges work, logout really ends it', async ({ page, browser }) => {
  const id = Date.now();
  const roomA = `e2e-a-${id}`;
  const roomB = `e2e-b-${id}`;

  const registerAs = async (p, name) => {
    await p.goto('/register');
    await p.locator('input[name="username"]').fill(name);
    await p.locator('input[name="email"]').fill(`${name}@example.com`);
    await p.locator('input[name="password"]').fill('password123');
    await p.getByRole('button', { name: /create account|register|sign up/i }).click();
    await expect(p).toHaveURL(/\/lobby/);
  };
  const createRoom = async (p, name) => {
    await p.getByRole('button', { name: /^create room$/i }).first().click();
    await p.getByPlaceholder(/general, dev-talk/i).fill(name);
    await p.getByRole('dialog').getByRole('button', { name: /^create room$/i }).click();
    await expect(p).toHaveURL(/\/chat\//);
  };

  await registerAs(page, `e2e_s_${id}`);
  await createRoom(page, roomA);

  // Nothing credential-like is kept in web storage.
  expect(await page.evaluate(() => [localStorage.getItem('token'), localStorage.getItem('user')])).toEqual([null, null]);

  // A second user joins room A (becoming a member), then opens their own room B.
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await registerAs(other, `e2e_o_${id}`);
  await other.getByRole('button', { name: new RegExp(roomA) }).click();
  await expect(other).toHaveURL(/\/chat\//);
  await expect(other.locator('header').getByText(/\d+ online/)).toBeVisible(); // join_room processed
  await other.goto('/lobby');
  await createRoom(other, roomB);

  // A message in room A shows up as an unread badge in the other user's sidebar.
  const input = page.getByPlaceholder(/type a message/i);
  await input.fill('ping from room A');
  await input.press('Enter');
  await expect(page.getByText('ping from room A')).toBeVisible();
  const badge = other.getByRole('button', { name: new RegExp(roomA) }).locator('.bg-red-500');
  await expect(badge).toHaveText('1');

  // Reload: the httpOnly refresh cookie restores the session; history shows the newest message.
  await page.reload();
  await expect(page).toHaveURL(/\/chat\//);
  await expect(page.getByText('ping from room A')).toBeVisible();

  // Logout ends the session server-side: a reload does not bring it back.
  await page.getByRole('button', { name: /logout/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/lobby');
  await expect(page).toHaveURL(/\/login/);

  await otherCtx.close();
});
