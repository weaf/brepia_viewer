import React from 'react';
import { Parameter } from '@shared/types';
import { Slider } from '@/components/ui/slider';
import {
  calculateParameterRange,
  calculateParameterStep,
  validateParameterValue,
} from '@/utils/parameterUtils';
import { formatParameterValue } from '@/lib/parameterPresentation';

interface ParameterSliderProps {
  param: Parameter;
  onValueChange: (value: number) => void;
  onValueCommit: (value: number) => void;
  step?: number;
  /** Accessible name; defaults to "<display name> slider". */
  ariaLabel?: string;
  /**
   * The model's original value, shown as a tick on the track. The parsed
   * defaultValue follows edits (they rewrite the source), so the tick
   * must come from the baseline, not from defaultValue.
   */
  originalValue?: number;
}

function ParameterSliderBase({
  param,
  onValueChange,
  onValueCommit,
  step,
  ariaLabel,
  originalValue,
}: ParameterSliderProps) {
  const { min, max } = calculateParameterRange(param);
  const calculatedStep = Number.isFinite(step) && step! > 0
    ? step! : calculateParameterStep(param);
  const sliderValue = Number(validateParameterValue(param, param.value));
  const markerValue = Number(
    validateParameterValue(
      param,
      originalValue !== undefined && Number.isFinite(originalValue)
        ? originalValue
        : param.defaultValue,
    ),
  );

  return (
    <Slider
      id={`${param.name}-slider`}
      name={param.name}
      aria-label={ariaLabel ?? `${param.displayName} slider`}
      aria-valuetext={formatParameterValue(param, sliderValue)}
      className="w-full"
      defaultMarkerStyle="line"
      onValueChange={([newValue]) => {
        if (Number.isFinite(newValue)) onValueChange(newValue);
      }}
      onValueCommit={([newValue]) => {
        if (!Number.isFinite(newValue)) return;
        onValueCommit(newValue);
        onValueChange(newValue);
      }}
      min={min}
      max={max}
      value={[sliderValue]}
      defaultValue={[markerValue]}
      step={calculatedStep}
    />
  );
}

export const ParameterSlider = React.memo(ParameterSliderBase);
