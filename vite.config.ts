import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import fs from "node:fs";
import path from "path";
import http from "node:http";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import type { Plugin } from "vite";

// The Nitro server always runs at /. Static builds support both the GitHub project URL
// and the root of viewer.notydesign.se using a build-time base path.
const staticViewerBuild = process.env.STATIC_VIEWER === "1";
const appBase = staticViewerBuild ? (process.env.STATIC_VIEWER_BASE || "/brepia_viewer/") : "/";
const stableArtifactDir = (
  process.env.BREPIA_PUBLIC_ARTIFACT_DIR ||
  process.env.BREPIA_PUBLIC_ARTIFACT_DIR
)?.trim();
const requestedPort = Number(process.env.BREPIA_VIEWER_PORT || 8005);
const vitePort = Number.isInteger(requestedPort) && requestedPort >= 1 && requestedPort <= 65535
  ? requestedPort
  : 8005;

function serveOpenScadWasm(): Plugin {
  const wasmPath = path.resolve(
    import.meta.dirname,
    "src/vendor/openscad-wasm/openscad.wasm",
  );

  const installMiddleware = (server: {
    middlewares: {
      use: (
        handler: (
          req: http.IncomingMessage,
          res: http.ServerResponse,
          next: (error?: unknown) => void,
        ) => void,
      ) => void;
    };
  }) => {
    server.middlewares.use((req, res, next) => {
      if (!req.url) return next();

      const url = new URL(req.url, "http://localhost");
      if (
        url.searchParams.has("import") ||
        url.searchParams.has("url") ||
        !url.pathname.endsWith("/openscad.wasm")
      ) {
        return next();
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/wasm");
      res.setHeader("Cache-Control", "no-cache");
      fs.createReadStream(wasmPath)
        .on("error", (error) => next(error))
        .pipe(res);
    });
  };

  return {
    name: "serve-openscad-wasm",
    configureServer(server) {
      installMiddleware(server);
    },
    configurePreviewServer(server) {
      installMiddleware(server);
    },
  };
}

const vendorChunkTest = (id: string) =>
  id.includes("/node_modules/react/") ||
  id.includes("/node_modules/react-dom/") ||
  id.includes("/node_modules/@tanstack/react-router/") ||
  id.includes("/node_modules/@tanstack/react-start/") ||
  id.includes("/node_modules/lucide-react/");

const radixChunkTest = (id: string) => id.includes("/node_modules/@radix-ui/");

const threeChunkTest = (id: string) => id.includes("/node_modules/three/");

const reactThreeChunkTest = (id: string) =>
  id.includes("/node_modules/@react-three/") ||
  id.includes("/node_modules/three-stdlib/");

export default defineConfig({
  base: appBase,
  plugins: [
    serveOpenScadWasm(),
    tanstackStart({
      router: {
        basepath: appBase,
        semicolons: true,
      },
      spa: {
        enabled: !staticViewerBuild,
        maskPath: appBase,
      },
      ...(staticViewerBuild
        ? {
            prerender: {
              enabled: true,
              autoStaticPathsDiscovery: true,
              crawlLinks: true,
              failOnError: true,
            },
          }
        : {}),
    }),
    nitro({
      baseURL: appBase,
      inlineDynamicImports: true,
      routeRules: {
        "/**": {
          headers: {
            // Keep in sync with the production CSP meta tag in
            // src/routes/__root.tsx (static hosting cannot set headers).
            // connect-src allows arbitrary HTTPS for user-chosen URL import
            // and the GitHub API; scripts/workers stay same-origin.
            "Content-Security-Policy":
              "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https: wss:; worker-src 'self' blob:; manifest-src 'self'",
            "Permissions-Policy":
              "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
          },
        },
      },
      output: stableArtifactDir
        ? { dir: path.join(stableArtifactDir, "nitro") }
        : undefined,
    }),
    react(),
  ],
  resolve: {
    alias: {
      "@/vendor/openscad-wasm/openscad.js": path.resolve(
        import.meta.dirname,
        "./src/vendor/openscad-wasm/runtime.ts",
      ),
      "@": path.resolve(import.meta.dirname, "./src"),
      "@shared": path.resolve(import.meta.dirname, "./shared"),
    },
  },
  build: {
    chunkSizeWarningLimit: 750,

    outDir: "dist/brepia",
    emptyOutDir: true,

    sourcemap: !staticViewerBuild,
  },
  environments: {
    client: {
      build: {
        outDir: "dist/brepia",
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                { name: "vendor", test: vendorChunkTest },
                { name: "radix-ui", test: radixChunkTest },
                { name: "three", test: threeChunkTest },
                { name: "react-three", test: reactThreeChunkTest },
              ],
            },
          },
        },
      },
    },
    server: {
      build: {
        outDir: "dist/server",
      },
    },
  },
  preview: {
    port: vitePort,
    strictPort: false,
    host: true,
  },
  server: {
    port: vitePort,
    strictPort: false,
    open: false,
    host: true,
    allowedHosts: ["alpine.0r4cl3.se", "db.noty.se"],
  },
  test: {
    // Playwright specs under tests/e2e run via `npm run test:e2e`, not Vitest;
    // without this Vitest collects them and crashes on Playwright's test().
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary"],
      include: ["src/**/*.{ts,tsx}", "shared/**/*.ts"],
      exclude: [
        "src/vendor/**",
        "src/**/*.test.{ts,tsx}",
        "src/routeTree.gen.ts",
      ],
      // Thresholds set from the first full CI coverage run (PR #78,
      // 2026-12-19, sharded over 8 runners): lines 54.68%, statements
      // 59.7%, functions 58.16%, branches 56.57%. Set slightly below the
      // measured values; raise as coverage improves and never lower
      // without a changelog note. CI enforces these in the coverage job
      // via scripts/merge-coverage.mjs.
      thresholds: {
        lines: 53,
        statements: 58,
        functions: 57,
        branches: 55,
      },
    },
  },
  optimizeDeps: {
    exclude: ["@zip.js/zip.js", "three", "three-stdlib"],
  },
});
