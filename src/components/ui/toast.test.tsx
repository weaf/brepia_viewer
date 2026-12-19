import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Toast, ToastClose, ToastProvider, ToastViewport } from './toast';

// Regression: on mobile the viewport used to sit at the top, full width, so a
// toast (and its pointer-events-auto close button) could cover header controls
// and intermittently intercept clicks (static-smoke flake on PR #78).
describe('toast viewport click-through', () => {
  const html = renderToString(
    <ToastProvider>
      <Toast open>
        <ToastClose />
      </Toast>
      <ToastViewport />
    </ToastProvider>,
  );

  it('anchors the viewport to the bottom, not the top', () => {
    expect(html).toContain('bottom-0');
    expect(html).not.toContain('top-0 z-[100]');
    expect(html).not.toContain('flex-col-reverse');
  });

  it('keeps viewport click-through', () => {
    expect(html).toContain('pointer-events-none fixed bottom-0');
    expect(html).toContain('style="pointer-events:none"');
  });
});
