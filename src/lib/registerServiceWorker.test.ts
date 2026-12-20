import { describe, expect, it, vi } from "vitest";
import {
  isSecureOrigin,
  registerServiceWorker,
  type ServiceWorkerContainerLike,
  type ServiceWorkerRegistrationLike,
} from "./registerServiceWorker";

function fakeRegistration(
  overrides: Partial<ServiceWorkerRegistrationLike> = {},
): ServiceWorkerRegistrationLike & {
  listeners: Record<string, Array<() => void>>;
} {
  const listeners: Record<string, Array<() => void>> = {};
  return {
    waiting: null,
    installing: null,
    listeners,
    addEventListener: (type, listener) => {
      (listeners[type] ??= []).push(listener);
    },
    update: vi.fn(async () => undefined),
    ...overrides,
  };
}

function fakeContainer(
  registration: ServiceWorkerRegistrationLike,
  controller: unknown = null,
): ServiceWorkerContainerLike & {
  register: ReturnType<typeof vi.fn>;
  listeners: Record<string, Array<() => void>>;
} {
  const listeners: Record<string, Array<() => void>> = {};
  return {
    controller,
    listeners,
    register: vi.fn(async () => registration),
    addEventListener: (type, listener) => {
      (listeners[type] ??= []).push(listener);
    },
  };
}

const httpsLocation = {
  protocol: "https:",
  hostname: "viewer.notydesign.se",
  reload: vi.fn(),
};

describe("isSecureOrigin", () => {
  it("accepts https and localhost, rejects plain http elsewhere", () => {
    expect(isSecureOrigin(httpsLocation)).toBe(true);
    expect(
      isSecureOrigin({ protocol: "http:", hostname: "localhost" }),
    ).toBe(true);
    expect(
      isSecureOrigin({ protocol: "http:", hostname: "127.0.0.1" }),
    ).toBe(true);
    expect(
      isSecureOrigin({ protocol: "http:", hostname: "example.com" }),
    ).toBe(false);
  });
});

describe("registerServiceWorker", () => {
  it("registers sw.js under the base path on https", async () => {
    const container = fakeContainer(fakeRegistration());
    const ok = await registerServiceWorker({
      serviceWorker: container,
      location: httpsLocation,
      baseUrl: "/brepia_viewer/",
      isProduction: true,
    });
    expect(ok).toBe(true);
    expect(container.register).toHaveBeenCalledWith("/brepia_viewer/sw.js", {
      scope: "/brepia_viewer/",
    });
  });

  it("does not register in development, without support, or on insecure origins", async () => {
    const container = fakeContainer(fakeRegistration());
    await expect(
      registerServiceWorker({
        serviceWorker: container,
        location: httpsLocation,
        isProduction: false,
      }),
    ).resolves.toBe(false);
    await expect(
      registerServiceWorker({
        serviceWorker: null,
        location: httpsLocation,
        isProduction: true,
      }),
    ).resolves.toBe(false);
    await expect(
      registerServiceWorker({
        serviceWorker: container,
        location: { protocol: "http:", hostname: "example.com", reload: vi.fn() },
        isProduction: true,
      }),
    ).resolves.toBe(false);
    expect(container.register).not.toHaveBeenCalled();
  });

  it("swallows registration failures", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const container = fakeContainer(fakeRegistration());
    container.register.mockRejectedValueOnce(new Error("404"));
    await expect(
      registerServiceWorker({
        serviceWorker: container,
        location: httpsLocation,
        isProduction: true,
      }),
    ).resolves.toBe(false);
    warn.mockRestore();
  });

  it("offers a waiting update instead of forcing it, and applies on demand", async () => {
    const postMessage = vi.fn();
    const registration = fakeRegistration({ waiting: { postMessage } });
    const container = fakeContainer(registration, { existing: true });
    const reload = vi.fn();
    const onUpdateAvailable = vi.fn();

    await registerServiceWorker({
      serviceWorker: container,
      location: { ...httpsLocation, reload },
      isProduction: true,
      onUpdateAvailable,
    });

    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    expect(postMessage).not.toHaveBeenCalled();

    const applyUpdate = onUpdateAvailable.mock.calls[0][0] as () => void;
    applyUpdate();
    expect(postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(reload).not.toHaveBeenCalled();

    container.listeners["controllerchange"].forEach((listener) => listener());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not treat the first install as an update", async () => {
    const registration = fakeRegistration({
      waiting: { postMessage: vi.fn() },
    });
    const container = fakeContainer(registration, null);
    const onUpdateAvailable = vi.fn();
    await registerServiceWorker({
      serviceWorker: container,
      location: httpsLocation,
      isProduction: true,
      onUpdateAvailable,
    });
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });
});
