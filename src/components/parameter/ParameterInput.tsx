import React, { useEffect, useRef, useState } from 'react';
import { Parameter } from '@shared/types';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  calculateParameterStep,
  explainParameterValue,
  validateParameterValue,
  cssToHex,
} from '@/utils/parameterUtils';
import {
  enumChoiceHint,
  formatParameterValue,
  humanizeEnumChoice,
  parameterDisplayLabel,
  parameterMetaText,
  parameterUnit,
  printScopeHint,
  isPrintScopeParameter,
  translateKnownText,
} from '@/lib/parameterPresentation';
import { ParameterSlider } from '@/components/parameter/ParameterSlider';
import { Label } from '@/components/ui/label';
import { ColorPicker } from '@/components/parameter/ColorPicker';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { shouldClearClampNotice } from '@/lib/parameterPanel';

export function ParameterInput({
  param,
  handleCommit,
  originalValue,
}: {
  param: Parameter;
  handleCommit: (param: Parameter, value: Parameter['value']) => void;
  /** Model's original value from the baseline, for meta text and tick. */
  originalValue?: Parameter['value'];
}) {
  const [dragging, setDragging] = useState(false);
  const [paramState, setParamState] = useState<Parameter>(param);
  // Why the last typed value was adjusted (clamped/reset), if it was.
  const [clampNotice, setClampNotice] = useState<string | null>(null);
  // The value this field last committed, and the last value the parent
  // handed in. Together they tell the echo of our own clamped commit
  // (keep the notice) apart from an outside change such as reset,
  // variant or history restore (the notice is stale; clear it).
  const lastCommittedRef = useRef<Parameter['value'] | undefined>(undefined);
  const previousParamValueRef = useRef<Parameter['value']>(param.value);

  useEffect(() => {
    setParamState(param);
    if (
      shouldClearClampNotice(
        previousParamValueRef.current,
        param.value,
        lastCommittedRef.current,
      )
    ) {
      setClampNotice(null);
    }
    previousParamValueRef.current = param.value;
  }, [param]);

  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    }
  };

  const handleValueChange = (value: Parameter['value']) => {
    setClampNotice(null);
    setParamState({ ...paramState, value });
  };

  const commitValue = (value: Parameter['value']) => {
    lastCommittedRef.current = value;
    setParamState({ ...paramState, value });
    handleCommit(paramState, value);
  };

  // Any deliberate new value (slider, select, switch, valid typing)
  // supersedes an earlier clamp warning. The blur handlers below use
  // commitValue directly so the notice they just set survives.
  const handleValueCommit = (value: Parameter['value']) => {
    setClampNotice(null);
    commitValue(value);
  };

  // OpenSCAD Customizer enum options are one constrained choice. Use a native
  // select so long labels occupy one line and mobile devices get a compact,
  // touch-friendly system picker instead of wrapping segmented buttons.
  if (paramState.options && paramState.options.length > 0) {
    const options = paramState.options;
    const currentValue = String(paramState.value);
    const currentOption = options.find((option) => String(option.value) === currentValue);
    const currentLabel = humanizeEnumChoice(
      currentOption?.value ?? currentValue,
      currentOption?.label,
    );
    const hint = (isPrintScopeParameter(paramState) ? printScopeHint(currentOption?.value ?? currentValue) : null) ?? enumChoiceHint(currentOption?.value ?? currentValue);
    const originalOption =
      originalValue !== undefined
        ? options.find((option) => String(option.value) === String(originalValue))
        : undefined;

    return (
      <div className="w-full min-w-0">
        <Label
          htmlFor={paramState.name}
          className="mb-1 block min-w-0 break-words text-xs font-normal leading-snug text-adam-neutral-300"
          title={paramState.displayName}
        >
          {parameterDisplayLabel(paramState)}
        </Label>
        <div className="relative min-w-0">
          <select
            id={paramState.name}
            name={paramState.name}
            aria-label={parameterDisplayLabel(paramState)}
            value={currentValue}
            title={currentLabel}
            onChange={(event) => {
              const selected = options.find(
                (option) => String(option.value) === event.target.value,
              );
              if (selected) handleValueCommit(selected.value);
            }}
            className="brepia-select h-10 w-full min-w-0 appearance-none overflow-hidden text-ellipsis whitespace-nowrap rounded-md border border-adam-neutral-700 bg-adam-neutral-900 py-1 pl-3 pr-8 text-sm text-adam-text-primary outline-none transition-colors hover:border-adam-neutral-500 focus-visible:ring-2 focus-visible:ring-adam-blue"
          >
            {!currentOption && (
              <option value={currentValue} disabled>
                {currentLabel} (not in options)
              </option>
            )}
            {options.map((option) => (
              <option key={String(option.value)} value={String(option.value)}>
                {translateKnownText(humanizeEnumChoice(option.value, option.label))}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-adam-neutral-400"
            aria-hidden="true"
          />
        </div>
        {(hint || originalOption) && (
          <p className="mt-1 text-[11px] leading-snug text-adam-neutral-400">
            {hint}
            {hint && originalOption ? " " : ""}
            {originalOption &&
              `Original ${humanizeEnumChoice(originalOption.value, originalOption.label)}`}
          </p>
        )}
      </div>
    );
  }
  if (!paramState.type || paramState.type === 'number') {
    const unit = parameterUnit(paramState);
    const meta = parameterMetaText(paramState, originalValue);
    const numericValue = Number(paramState.value);
    const stepBy = (direction: 1 | -1) => {
      const step = calculateParameterStep(paramState);
      const base = Number.isFinite(numericValue) ? numericValue : 0;
      const next = Number(
        validateParameterValue(paramState, base + direction * step),
      );
      // Round to the step's precision so 0.30000000004 never shows.
      const decimals = step >= 1 ? 0 : Math.max(0, -Math.floor(Math.log10(step)));
      handleValueCommit(
        Math.round(next * Math.pow(10, decimals)) / Math.pow(10, decimals),
      );
    };
    const stepperClass =
      "flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-adam-neutral-700 text-adam-neutral-200 transition-colors hover:border-adam-neutral-500 hover:bg-adam-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue";
    return (
      <div className="w-full min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <Label
            className="min-w-0 break-words text-xs font-normal leading-snug text-adam-neutral-300"
            htmlFor={paramState.name}
          >
            {paramState.displayName}
          </Label>
          <div className="flex shrink-0 items-center gap-1.5">
            <Input
              id={paramState.name}
              name={paramState.name}
              autoComplete="off"
              inputMode="decimal"
              className="h-9 w-20 rounded-lg bg-adam-neutral-800 px-2 text-right text-sm text-adam-text-primary transition-colors selection:bg-adam-blue/50 selection:text-brepia-on-accent focus:outline-none [@media(hover:hover)]:hover:bg-adam-neutral-700"
              value={String(paramState.value)}
              onKeyDown={onEnter}
              onChange={(e) => handleValueChange(e.target.value)}
              onFocus={(e) => e.target.select()}
              aria-describedby={clampNotice ? `${paramState.name}-notice` : undefined}
              onBlur={() => {
                const explained = explainParameterValue(
                  paramState,
                  paramState.value,
                );
                setClampNotice(explained.notice);
                commitValue(explained.value);
              }}
            />
            {unit && (
              <span className="w-6 text-left text-xs text-adam-neutral-300">
                {unit}
              </span>
            )}
          </div>
        </div>
        <div className="relative mt-0.5 flex items-center gap-1">
          <button
            type="button"
            aria-label={`Decrease ${paramState.displayName}`}
            className={stepperClass}
            onClick={() => stepBy(-1)}
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <div
            className="min-w-0 flex-1"
            onPointerDown={() => setDragging(true)}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onPointerLeave={() => setDragging(false)}
          >
            <ParameterSlider
              param={paramState}
              originalValue={
                typeof originalValue === 'number' ? originalValue : undefined
              }
              onValueChange={handleValueChange}
              onValueCommit={handleValueCommit}
            />
          </div>
          <button
            type="button"
            aria-label={`Increase ${paramState.displayName}`}
            className={stepperClass}
            onClick={() => stepBy(1)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          {dragging && Number.isFinite(numericValue) && (
            <span
              aria-hidden="true"
              data-testid="parameter-value-bubble"
              className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-md border border-brepia-overlay-border/15 bg-adam-neutral-900 px-2 py-0.5 text-xs font-semibold text-adam-text-primary shadow"
            >
              {formatParameterValue(paramState, numericValue)}
            </span>
          )}
        </div>
        {meta && (
          <p className="mt-0.5 text-[11px] leading-snug text-adam-neutral-400">
            {meta}
          </p>
        )}
        {clampNotice && (
          <p
            id={`${paramState.name}-notice`}
            role="status"
            data-testid="parameter-clamp-notice"
            className="mt-1 text-[11px] text-brepia-warning"
          >
            {clampNotice}
          </p>
        )}
      </div>
    );
  }
  if (param.type === 'boolean') {
    return (
      <div className="grid w-full grid-cols-[80px_1fr] items-center gap-3">
        <Label
          className="min-w-0 break-words text-xs font-normal leading-snug text-adam-neutral-300"
          htmlFor={paramState.name}
        >
          {paramState.displayName}
        </Label>
        <Switch
          id={paramState.name}
          name={paramState.name}
          aria-label={paramState.displayName}
          checked={Boolean(paramState.value)}
          onCheckedChange={(checked) => handleValueCommit(checked)}
        />
      </div>
    );
  }
  if (param.type === 'string') {
    const currentValue = String(paramState.value);
    const hex = cssToHex(currentValue);
    const isColor = hex !== '';
    if (isColor) {
      // Strip the redundant "Color" suffix — the whole color section groups
      // these together and the swatch/hex already signal it's a color. Keeps
      // the 80px label column from wrapping multi-word names to two lines.
      const labelText =
        paramState.displayName.replace(/\s*color$/i, '').trim() ||
        paramState.displayName;
      return (
        <div className="grid w-full grid-cols-[80px_1fr] items-center gap-3">
          <Label
            className="min-w-0 break-words text-xs font-normal leading-snug text-adam-neutral-300"
            htmlFor={paramState.name}
            title={paramState.displayName}
          >
            {labelText}
          </Label>
          <ColorPicker
            label={paramState.displayName}
            color={hex}
            onChange={(next) => handleValueCommit(next.toUpperCase())}
          />
        </div>
      );
    }
    return (
      <div className="grid w-full grid-cols-[80px_1fr] items-center gap-3">
        <Label
          className="min-w-0 break-words text-xs font-normal leading-snug text-adam-neutral-300"
          htmlFor={paramState.name}
        >
          {paramState.displayName}
        </Label>
        <div className="flex min-w-0 flex-col gap-1">
        <Input
          id={paramState.name}
          name={paramState.name}
          autoComplete="off"
          aria-label={paramState.displayName}
          className="h-6 w-full min-w-0 rounded-md bg-adam-neutral-800 px-2 text-left text-xs text-adam-text-primary transition-colors selection:bg-adam-blue/50 selection:text-brepia-on-accent focus:outline-none [@media(hover:hover)]:hover:bg-adam-neutral-700"
          value={currentValue}
          onChange={(e) => handleValueChange(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => handleValueCommit(paramState.value)}
          onKeyDown={onEnter}
        />
        {(currentValue.includes("|") || (paramState.description ?? "").includes("|")) && (
          <button type="button" className="min-h-9 self-start text-[11px] font-medium text-adam-neutral-200 underline underline-offset-4"
            onClick={() => handleValueCommit(currentValue.endsWith("|") ? currentValue : `${currentValue}|`)}>
            Add line break
          </button>
        )}
        </div>
      </div>
    );
  }
  if (paramState.type === 'string[]') {
    if (Array.isArray(paramState.value)) {
      return (
        <div className="grid w-full grid-cols-[80px_1fr] items-start gap-3">
          <Label
            className="min-w-0 break-words pt-2 text-xs font-normal leading-snug text-adam-neutral-300"
            htmlFor={paramState.name}
          >
            {paramState.displayName}
          </Label>
          <div className="flex w-full flex-col gap-2">
            {paramState.value.map((value, index) => (
              <Input
                key={index}
                id={`${paramState.name}-${index}`}
                name={paramState.name}
                aria-label={`${paramState.displayName} ${index + 1}`}
                autoComplete="off"
                className="h-6 w-full min-w-0 rounded-md bg-adam-neutral-800 px-2 text-left text-xs text-adam-text-primary transition-colors selection:bg-adam-blue/50 selection:text-brepia-on-accent focus:outline-none [@media(hover:hover)]:hover:bg-adam-neutral-700"
                value={String(value)}
                onKeyDown={onEnter}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  handleValueChange(
                    (paramState.value as string[]).map(
                      (itemValue, itemIndex) =>
                        itemIndex === index ? e.target.value : itemValue,
                    ),
                  )
                }
                onBlur={(e) =>
                  handleValueCommit(
                    (paramState.value as string[]).map(
                      (itemValue, itemIndex) =>
                        itemIndex === index ? e.target.value : itemValue,
                    ),
                  )
                }
              />
            ))}
          </div>
        </div>
      );
    }
  }
  if (paramState.type === 'number[]') {
    if (Array.isArray(paramState.value)) {
      return (
        <div className="grid w-full grid-cols-[80px_1fr] items-start gap-3">
          <Label
            className="min-w-0 break-words pt-2 text-xs font-normal leading-snug text-adam-neutral-300"
            htmlFor={paramState.name}
          >
            {paramState.displayName}
          </Label>
          <div className="flex w-full flex-col gap-2">
            {paramState.value.map((value, index) => {
              const itemParam = {
                ...paramState,
                defaultValue: Array.isArray(paramState.defaultValue)
                  ? paramState.defaultValue[index]
                  : paramState.defaultValue,
                value: value,
              };

              return (
                <div key={index} className="flex w-full items-center gap-3">
                  <ParameterSlider
                    param={itemParam}
                    ariaLabel={`${paramState.displayName} ${index + 1} slider`}
                    onValueChange={(newValue) =>
                      handleValueChange(
                        (paramState.value as number[]).map(
                          (itemValue, itemIndex) =>
                            itemIndex === index ? newValue : itemValue,
                        ),
                      )
                    }
                    onValueCommit={(newValue) =>
                      handleValueCommit(
                        (paramState.value as number[]).map(
                          (itemValue, itemIndex) =>
                            itemIndex === index ? newValue : itemValue,
                        ),
                      )
                    }
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      id={`${paramState.name}-${index}`}
                      name={paramState.name}
                      aria-label={`${paramState.displayName} ${index + 1}`}
                      autoComplete="off"
                      className="h-6 w-14 rounded-md bg-adam-neutral-800 px-2 text-left text-xs text-adam-text-primary transition-colors selection:bg-adam-blue/50 selection:text-brepia-on-accent focus:outline-none [@media(hover:hover)]:hover:bg-adam-neutral-700"
                      value={String(value)}
                      onKeyDown={onEnter}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        handleValueChange(
                          (paramState.value as number[]).map(
                            (itemValue, itemIndex) =>
                              itemIndex === index
                                ? Number(e.target.value)
                                : itemValue,
                          ),
                        )
                      }
                      onBlur={(e) => {
                        const explained = explainParameterValue(
                          itemParam,
                          e.target.value,
                        );
                        setClampNotice(explained.notice);
                        const updatedValue = (paramState.value as number[]).map(
                          (itemValue, itemIndex) =>
                            itemIndex === index
                              ? (explained.value as number)
                              : itemValue,
                        );
                        commitValue(updatedValue as Parameter['value']);
                      }}
                    />
                    <span className="w-6 text-left text-xs text-adam-neutral-300">
                      {parameterUnit(paramState)}
                    </span>
                  </div>
                </div>
              );
            })}
            {clampNotice && (
              <p
                role="status"
                data-testid="parameter-clamp-notice"
                className="text-[11px] text-brepia-warning"
              >
                {clampNotice}
              </p>
            )}
          </div>
        </div>
      );
    }
  }
  if (paramState.type === 'boolean[]') {
    if (Array.isArray(paramState.value)) {
      return (
        <div className="grid w-full grid-cols-[80px_1fr] items-start gap-3">
          <Label
            className="min-w-0 break-words pt-2 text-xs font-normal leading-snug text-adam-neutral-300"
            htmlFor={paramState.name}
          >
            {paramState.displayName}
          </Label>
          <div className="flex w-full flex-col gap-2">
            {paramState.value.map((value, index) => (
              <Switch
                key={index}
                id={`${paramState.name}-${index}`}
                name={paramState.name}
                aria-label={`${paramState.displayName} ${index + 1}`}
                checked={Boolean(value)}
                onCheckedChange={(checked) =>
                  handleValueCommit(
                    (paramState.value as boolean[]).map(
                      (itemValue, itemIndex) =>
                        itemIndex === index ? checked : itemValue,
                    ),
                  )
                }
              />
            ))}
          </div>
        </div>
      );
    }
  }
}
