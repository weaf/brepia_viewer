import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Tony's rule: 3MF leaves the app only through the export menu. The menu and
// the physical-gradient worker share src/utils/orcaThreeMfExport.ts; the old
// gradient-local exporter and the panel's direct-download fallback are gone.
describe('single 3MF export path', () => {
  it('keeps only the export-menu exporter and one OFF parser', () => {
    expect(existsSync('src/utils/orcaThreeMfExport.ts')).toBe(true);
    expect(existsSync('src/lib/gradient/orcaThreeMfExport.ts')).toBe(false);
    expect(existsSync('src/utils/offParser.ts')).toBe(true);
    expect(existsSync('src/lib/gradient/offParser.ts')).toBe(false);
  });

  it('has no export branch in the preview worker or download button in the panel', () => {
    const worker = readFileSync('src/worker/gradientWorker.ts', 'utf8');
    expect(worker).not.toContain('exportFile');
    expect(worker).not.toMatch(/from ['"][^'"]*orcaThreeMfExport/);
    const panel = readFileSync('src/components/viewer/GradientPanel.tsx', 'utf8');
    expect(panel).not.toContain('Download physical 3MF');
    expect(panel).not.toContain('Prepare physical 3MF');
    expect(panel).toContain('Use Export → .3MF');
  });
});
