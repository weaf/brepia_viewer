/**
 * Registry of external print services the Export menu can hand the current
 * model to ("Order print"). Brepia stays generic: adding a service is a new
 * entry here, never new UI code. See docs/print-services.md for the
 * handoff protocol a service must implement.
 *
 * - `url` is opened in a new tab when the user picks the service.
 * - `origin` must be the origin of `url`; postMessage traffic is only
 *   accepted from, and only sent to, that origin.
 * - `handoffMethod: "postMessage"` services receive the model file through
 *   the protocol in docs/print-services.md. `"link"` services are simply
 *   opened, and the user downloads the model file here and uploads it there.
 */
export type PrintServiceHandoffMethod = "postMessage" | "link";

export interface PrintService {
  /** Stable, unique ID. */
  id: string;
  /** Name shown in the Export menu. */
  name: string;
  /** One line shown under the name in the Export menu. */
  description: string;
  /** Service page opened in a new tab. */
  url: string;
  /** Origin of `url`; the only origin handoff messages are exchanged with. */
  origin: string;
  handoffMethod: PrintServiceHandoffMethod;
}

export const PRINT_SERVICES: readonly PrintService[] = [
  {
    id: "noty-print-lab",
    name: "Noty Print Lab",
    description: "Get a price quote and order a 3D print of this model.",
    url: "https://weaf.github.io/Noty-design-print-price-estimator/",
    origin: "https://weaf.github.io",
    handoffMethod: "postMessage",
  },
];

/**
 * Validate the registry before any URL is opened or message is sent.
 * A broken entry must fail loudly here instead of opening the wrong page
 * or exchanging messages with an origin that does not match the URL.
 */
export function validatePrintServices(
  services: readonly PrintService[] = PRINT_SERVICES,
): readonly PrintService[] {
  const ids = new Set<string>();
  for (const service of services) {
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(service.id) || ids.has(service.id)) {
      throw new Error(`Invalid or duplicate print service ID: ${service.id}`);
    }
    ids.add(service.id);
    if (!service.name.trim() || !service.description.trim()) {
      throw new Error(`Print service ${service.id} needs a name and description.`);
    }
    let url: URL;
    try {
      url = new URL(service.url);
    } catch {
      throw new Error(`Print service ${service.id} has an invalid URL.`);
    }
    const isLocalhost =
      url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalhost)) {
      throw new Error(`Print service ${service.id} must use https.`);
    }
    if (url.origin !== service.origin) {
      throw new Error(
        `Print service ${service.id} origin ${service.origin} does not match its URL origin ${url.origin}.`,
      );
    }
    if (
      service.handoffMethod !== "postMessage" &&
      service.handoffMethod !== "link"
    ) {
      throw new Error(
        `Print service ${service.id} has an unknown handoff method.`,
      );
    }
  }
  return services;
}

/** The registered print services, validated. */
export function getPrintServices(): readonly PrintService[] {
  return validatePrintServices();
}
