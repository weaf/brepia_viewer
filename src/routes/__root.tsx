import { createRootRoute, HeadContent, Scripts } from '@tanstack/react-router';
import App from '@/App';
import appCss from '@/index.css?url';
import appearanceCss from '@/appearance.css?url';

// Static hosting (GitHub Pages) cannot set response headers, so the same
// policy the Nitro server sends as a header is also delivered as a meta tag
// in production. Keep in sync with vite.config.ts routeRules; frame-ancestors
// only works as a header and is set at the CDN (see docs/security-headers.md).
// connect-src allows arbitrary HTTPS because URL import fetches user-chosen
// .scad files and the GitHub API; scripts/workers stay same-origin.
// style-src/font-src allow Google Fonts, imported by src/index.css.
const contentSecurityPolicy = "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https: wss:; worker-src 'self' blob:; manifest-src 'self'";

const assetUrl = (path: string) =>
  `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}${path.replace(/^\//, '')}`;

// Keep the inline first-paint bootstrap aligned with AppearanceContext and
// the experimental theme ids in src/lib/experimentalTheme.ts.
const appearanceStorageKey =
  import.meta.env.VITE_PREVIEW_STORAGE_NAMESPACE === 'pr10'
    ? 'brepia-appearance-preview-pr10'
    : 'brepia-appearance';

const appearanceBootstrapScript = `
(() => {
  try {
    const stored = window.localStorage.getItem(${JSON.stringify(appearanceStorageKey)});
    const preference =
      stored === 'system' || stored === 'light' || stored === 'dark'
        ? stored
        : 'dark';
    const storedTheme = window.localStorage.getItem('brepia-experimental-theme');
    const experimentalTheme = [
      'light',
      'contrast',
      'ocean',
      'forest',
      'ember',
    ].includes(storedTheme)
      ? storedTheme
      : 'default';
    const resolved =
      experimentalTheme === 'light'
        ? 'light'
        : experimentalTheme !== 'default'
          ? 'dark'
          : preference === 'system'
            ? window.matchMedia('(prefers-color-scheme: dark)').matches
              ? 'dark'
              : 'light'
            : preference;
    const root = document.documentElement;
    root.dataset.appearance = preference;
    root.dataset.theme = resolved;
    root.dataset.experimentalTheme = experimentalTheme;
    root.classList.toggle('dark', resolved === 'dark');
    root.style.colorScheme = resolved;
  } catch {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.appearance = 'dark';
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.dataset.experimentalTheme = 'default';
    document.documentElement.style.colorScheme = 'dark';
  }
})();
`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { title: 'Brepia Viewer - Online OpenSCAD Editor and 3D Viewer' },
      { name: 'theme-color', content: '#191A1A' },
      { name: 'description', content: 'Free browser-based OpenSCAD model editing, 3D previews and STL export. No account required.' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'stylesheet', href: appearanceCss },
    ],
  }),
  component: RootComponent,
  errorComponent: ({ error }) => (
    <RootDocument>
      <App error={error} />
    </RootDocument>
  ),
});

function RootComponent() {
  return (
    <RootDocument>
      <App />
    </RootDocument>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <meta charSet="UTF-8" />
        {import.meta.env.PROD && (
          <>
            <meta httpEquiv="Content-Security-Policy" content={contentSecurityPolicy} />
            <meta name="referrer" content="strict-origin-when-cross-origin" />
          </>
        )}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0, viewport-fit=cover"
        />
        <script
          dangerouslySetInnerHTML={{ __html: appearanceBootstrapScript }}
        />
        <link
          rel="icon"
          type="image/svg+xml"
          href={assetUrl('brepia-mark.svg')}
        />
        <link
          rel="apple-touch-icon"
          sizes="192x192"
          href={assetUrl('icon-192.png')}
        />
        <link rel="manifest" href={assetUrl('site.webmanifest')} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
