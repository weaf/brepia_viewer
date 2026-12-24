import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DOWNLOAD_CACHE_NAME,
  DOWNLOAD_PATH_SEGMENT,
  downloadFile,
} from "./downloadUtils";

// The download helper touches document/navigator/caches/URL; stub
// the smallest surface that proves filename, MIME type and the
// delayed revocation that confirmation prompts depend on.
interface AnchorStub {
  href: string;
  download: string;
  rel: string;
  click: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

let anchors: AnchorStub[];
let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;

function stubDocument() {
  anchors = [];
  vi.stubGlobal("document", {
    createElement: () => {
      const anchor: AnchorStub = {
        href: "",
        download: "",
        rel: "",
        click: vi.fn(),
        remove: vi.fn(),
      };
      anchors.push(anchor);
      return anchor;
    },
    body: { appendChild: vi.fn() },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  stubDocument();
  createObjectURL = vi.fn(() => "blob:https://viewer.example/uuid-1234");
  revokeObjectURL = vi.fn();
  const RealURL = URL;
  class StubURL extends RealURL {}
  Object.assign(StubURL, { createObjectURL, revokeObjectURL });
  vi.stubGlobal("URL", StubURL);
  // No controlling service worker by default: blob fallback path.
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("caches", undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("downloadFile blob fallback", () => {
  it("stamps the declared MIME type on a Blob that had none", async () => {
    await downloadFile({
      content: new Blob(["3mf-bytes"]),
      filename: "pokemon_ball.3mf",
      mimeType: "model/3mf",
    });
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("model/3mf");
    expect(anchors).toHaveLength(1);
    expect(anchors[0].download).toBe("pokemon_ball.3mf");
    expect(anchors[0].href).toBe("blob:https://viewer.example/uuid-1234");
    expect(anchors[0].click).toHaveBeenCalledOnce();
  });

  it("does not revoke the blob URL until the confirmation window passes", async () => {
    await downloadFile({
      content: new Blob(["stl"]),
      filename: "box.stl",
      mimeType: "model/stl",
    });
    // The old code revoked synchronously; browsers that ask before
    // saving then resolved a dead URL and fell back to the UUID.
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(59_999);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledWith(
      "blob:https://viewer.example/uuid-1234",
    );
  });

  it("keeps string content and its filename/MIME pair", async () => {
    await downloadFile({
      content: "cube(10);",
      filename: "box.scad",
      mimeType: "text/plain",
    });
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("text/plain");
    expect(await blob.text()).toBe("cube(10);");
    expect(anchors[0].download).toBe("box.scad");
  });
});

describe("downloadFile service-worker route", () => {
  it("stages the file under a URL ending in the real filename", async () => {
    const put = vi.fn(async () => {});
    const del = vi.fn(async () => true);
    const keys = vi.fn(async () => []);
    vi.stubGlobal("caches", {
      open: vi.fn(async (name: string) => {
        expect(name).toBe(DOWNLOAD_CACHE_NAME);
        return { put, delete: del, keys };
      }),
    });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        controller: {},
        getRegistration: async () => ({
          scope: "https://viewer.example/",
        }),
      },
    });

    await downloadFile({
      content: new Blob(["3mf-bytes"]),
      filename: "pokemon_ball.3mf",
      mimeType: "model/3mf",
    });

    expect(createObjectURL).not.toHaveBeenCalled();
    expect(put).toHaveBeenCalledOnce();
    const [stagedUrl, stagedResponse] = put.mock.calls[0] as unknown as [
      string,
      Response,
    ];
    expect(stagedUrl).toContain(`/${DOWNLOAD_PATH_SEGMENT}/`);
    expect(stagedUrl.endsWith("/pokemon_ball.3mf")).toBe(true);
    expect(stagedResponse.headers.get("content-type")).toBe("model/3mf");
    expect(stagedResponse.headers.get("content-disposition")).toContain(
      'filename="pokemon_ball.3mf"',
    );
    expect(await stagedResponse.text()).toBe("3mf-bytes");
    expect(anchors[0].href).toBe(stagedUrl);
    expect(anchors[0].download).toBe("pokemon_ball.3mf");
    expect(anchors[0].click).toHaveBeenCalledOnce();

    // Staged copy is cleaned up after the confirmation window.
    expect(del).not.toHaveBeenCalledWith(stagedUrl);
    vi.advanceTimersByTime(60_000);
    expect(del).toHaveBeenCalledWith(stagedUrl);
  });

  it("falls back to a blob URL when staging fails", async () => {
    vi.stubGlobal("caches", {
      open: vi.fn(async () => {
        throw new Error("quota");
      }),
    });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        controller: {},
        getRegistration: async () => ({
          scope: "https://viewer.example/",
        }),
      },
    });

    await downloadFile({
      content: new Blob(["stl"]),
      filename: "box.stl",
      mimeType: "model/stl",
    });

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(anchors[0].download).toBe("box.stl");
    expect(anchors[0].click).toHaveBeenCalledOnce();
  });
});
