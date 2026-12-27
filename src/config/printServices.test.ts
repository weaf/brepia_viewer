import { describe, expect, it } from "vitest";
import {
  getPrintServices,
  validatePrintServices,
  type PrintService,
} from "./printServices";

const service = (overrides: Partial<PrintService> = {}): PrintService => ({
  id: "example-print",
  name: "Example Print",
  description: "Order a print.",
  url: "https://print.example.com/order/",
  origin: "https://print.example.com",
  handoffMethod: "postMessage",
  ...overrides,
});

describe("print service registry", () => {
  it("registers Noty Print Lab as the first postMessage service", () => {
    const services = getPrintServices();
    expect(services).toHaveLength(1);
    expect(services[0]).toMatchObject({
      id: "noty-print-lab",
      name: "Noty Print Lab",
      url: "https://weaf.github.io/Noty-design-print-price-estimator/",
      origin: "https://weaf.github.io",
      handoffMethod: "postMessage",
    });
  });

  it("accepts a link-only service and a localhost development service", () => {
    expect(
      validatePrintServices([
        service({ handoffMethod: "link" }),
        service({
          id: "local-dev",
          url: "http://localhost:5173/",
          origin: "http://localhost:5173",
        }),
      ]),
    ).toHaveLength(2);
  });

  it("rejects duplicate ids, origin mismatch and non-https URLs", () => {
    expect(() => validatePrintServices([service(), service()])).toThrow(
      /duplicate/,
    );
    expect(() =>
      validatePrintServices([service({ origin: "https://evil.example.com" })]),
    ).toThrow(/does not match/);
    expect(() =>
      validatePrintServices([
        service({
          url: "http://print.example.com/order/",
          origin: "http://print.example.com",
        }),
      ]),
    ).toThrow(/https/);
    expect(() =>
      validatePrintServices([service({ url: "not a url" })]),
    ).toThrow(/invalid URL/);
  });
});
