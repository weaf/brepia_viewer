import { useState } from "react";
import { Box, Download, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dismissOnboarding, isOnboardingDismissed } from "@/lib/onboarding";

const steps = [
  {
    icon: Box,
    title: "Pick a model",
    text: "Open a built-in model below, or drop your own .scad file anywhere on this page.",
  },
  {
    icon: SlidersHorizontal,
    title: "Customize",
    text: "Change the name, size and options — for example the name on a sign — and see the model update right away.",
  },
  {
    icon: Download,
    title: "Download your file",
    text: "Download a file for your own printer. No printer? Order print can send the model to a print service instead.",
  },
] as const;

/**
 * First-visit explanation of what the app does. Dismissing it is remembered
 * in localStorage, so returning visitors go straight to their models.
 */
export function OnboardingCard() {
  const [dismissed, setDismissed] = useState(isOnboardingDismissed);
  if (dismissed) return null;
  return (
    <section
      aria-labelledby="onboarding-title"
      data-testid="onboarding-card"
      className="brepia-panel relative mt-3 border border-adam-neutral-700 bg-adam-background-1 p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="onboarding-title" className="text-base font-semibold">
          Customize a 3D model, then download it for your printer
        </h2>
        <button
          type="button"
          aria-label="Dismiss introduction"
          className="-mr-1 -mt-1 shrink-0 rounded p-2 text-adam-neutral-300 transition-colors hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
          onClick={() => {
            dismissOnboarding();
            setDismissed(true);
          }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <ol className="mt-3 grid gap-2 sm:mt-4 sm:grid-cols-3 sm:gap-4">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-adam-neutral-600 text-adam-neutral-200"
            >
              <step.icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-medium">
                {index + 1}. {step.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-adam-neutral-300">
                {step.text}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs leading-relaxed text-adam-neutral-300">
        No sign-in is needed. Your changes are saved automatically in this
        browser. Advanced tools, like the color gradient, are there when you
        want them — you do not need them to get started.
      </p>
      <div className="mt-3 flex flex-wrap gap-2 sm:mt-4">
        <Button asChild className="bg-brepia-primary-button text-brepia-primary-button-text hover:bg-brepia-primary-button-hover">
          <a href="#built-in-models">Browse built-in models</a>
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-adam-neutral-200"
          onClick={() => {
            dismissOnboarding();
            setDismissed(true);
          }}
        >
          Got it
        </Button>
      </div>
    </section>
  );
}
