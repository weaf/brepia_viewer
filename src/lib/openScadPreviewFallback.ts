import { isOpenScadOutputLimitError } from './openScadLimits';
import { OpenScadTimeoutError } from './openScadTimeoutError';

export function isOpenScadTimeoutError(error: unknown): boolean {
  return error instanceof OpenScadTimeoutError ||
    (error instanceof Error &&
      /OpenSCAD worker timed out|OpenSCAD operation timed out/i.test(error.message));
}

export type PreviewFallbackResult<T> = {
  response: T;
  /** Colored OFF was dropped; the preview is binary STL only. */
  usedFallback: boolean;
  /**
   * The full preview timed out (or exceeded the output limit) and the
   * retry compiled with $preview=true, i.e. the model's own fast
   * preview geometry. Exports must rebuild full quality instead of
   * reusing this geometry.
   */
  usedFastPreview: boolean;
};

/**
 * Only the interactive preview may lose colors or detail: export and
 * source-aware probes stay strict. Retries, in order: without color
 * data after an output-limit error, then with the model's own fast
 * preview ($preview=true) after a timeout or a repeated limit error.
 */
export async function requestPreviewWithOutputFallback<T>(
  request: (includeColorData: boolean | undefined, fastPreview: boolean) => Promise<T>,
  includeColorData: boolean | undefined,
  isCurrent: () => boolean,
): Promise<PreviewFallbackResult<T>> {
  const fastRetry = async (): Promise<PreviewFallbackResult<T>> => {
    try {
      return {
        response: await request(includeColorData, true),
        usedFallback: false,
        usedFastPreview: true,
      };
    } catch (error) {
      // Even the fast geometry can exceed the limit with color data;
      // one last try as fast binary STL only.
      if (!isCurrent() || includeColorData === false || !isOpenScadOutputLimitError(error)) {
        throw error;
      }
      return { response: await request(false, true), usedFallback: true, usedFastPreview: true };
    }
  };
  try {
    return { response: await request(includeColorData, false), usedFallback: false, usedFastPreview: false };
  } catch (error) {
    if (!isCurrent()) throw error;
    if (isOpenScadOutputLimitError(error) && includeColorData !== false) {
      try {
        return { response: await request(false, false), usedFallback: true, usedFastPreview: false };
      } catch (retryError) {
        if (!isCurrent() || (!isOpenScadTimeoutError(retryError) && !isOpenScadOutputLimitError(retryError))) {
          throw retryError;
        }
        return fastRetry();
      }
    }
    if (isOpenScadTimeoutError(error) || isOpenScadOutputLimitError(error)) {
      return fastRetry();
    }
    throw error;
  }
}
