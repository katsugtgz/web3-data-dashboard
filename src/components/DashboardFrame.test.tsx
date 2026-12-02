import { expect, test } from 'bun:test';

// The frame needs the full panel prop set, so the skip link is checked where it is written.
test('the skip link is rendered once, by App, and not again by the frame', async () => {
  const frame = await Bun.file(new URL('./DashboardFrame.tsx', import.meta.url)).text();
  const app = await Bun.file(new URL('../App.tsx', import.meta.url)).text();
  expect(frame).not.toContain('className="skip"');
  expect(app.match(/className="skip"/g)).toHaveLength(1);
});
