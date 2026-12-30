import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { OpenScadConsolePanel } from './OpenScadConsolePanel';
import { parseOpenScadConsoleLog } from '@/lib/openScadConsole';

describe('OpenScadConsolePanel', () => {
  it('renders nothing when the compile produced no console output', () => {
    const html = renderToString(
      <OpenScadConsolePanel log={parseOpenScadConsoleLog({ stdErr: [] })} />,
    );
    expect(html).toBe('');
  });

  it('shows echo output collapsed with a count summary', () => {
    const html = renderToString(
      <OpenScadConsolePanel
        log={parseOpenScadConsoleLog({ stdErr: ['ECHO: width = 42'] })}
      />,
    );
    expect(html).toContain('Technical details');
    expect(html).toContain('1 echo');
    expect(html).toContain('no action needed');
    expect(html).toContain('width = 42');
    expect(html).not.toContain('open=""');
  });

  it('opens automatically when warnings or errors are present', () => {
    const html = renderToString(
      <OpenScadConsolePanel
        log={parseOpenScadConsoleLog({
          stdErr: [
            "WARNING: Ignoring unknown module 'cuboid'",
            'ECHO: done',
          ],
        })}
      />,
    );
    expect(html).toContain('open=""');
    expect(html).toContain('1 warning');
    expect(html).toContain('needs attention');
    expect(html).toContain('Ignoring unknown module');
    // Level is conveyed in text, not by color alone.
    expect(html).toContain('Warning:');
  });

  it('reports omitted lines when output was truncated', () => {
    const html = renderToString(
      <OpenScadConsolePanel
        log={{
          entries: [{ level: 'echo', prefix: 'ECHO', text: 'first' }],
          truncatedCount: 12,
        }}
      />,
    );
    expect(html).toContain('12 more console lines not shown');
  });
});
