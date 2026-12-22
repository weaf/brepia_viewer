import { describe, expect, it } from 'vitest';
import type { Parameter } from '@shared/types';
import { updateParameter as updateParameterCore } from '@/lib/utilsCore';
import {
  calculateParameterRange, calculateParameterStep, cssToHex, escapeQuotes,
  escapeRegExp, escapeReplacement, isColorParameter, isMeasurementParameter,
  explainParameterValue, updateParameter, validateParameterValue,
} from './parameterUtils';

const param = (over: Partial<Parameter>): Parameter => ({
  name: 'width', displayName: 'Width', value: 10, defaultValue: 10, type: 'number', ...over,
});

describe('parameter ranges and validation', () => {
  it('uses explicit range and clamps values', () => {
    const p = param({ range: { min: 0, max: 20, step: 2 } });
    expect(calculateParameterRange(p)).toMatchObject({ min: 0, max: 20 });
    expect(calculateParameterStep(p)).toBeGreaterThan(0);
    expect(validateParameterValue(p, 99)).toBe(20);
    expect(validateParameterValue(p, -5)).toBe(0);
    expect(validateParameterValue(p, Number.NaN)).toBe(10);
  });
  it('passes through non-numeric values', () => {
    expect(validateParameterValue(param({ type: 'string', value: 'x', defaultValue: 'y' }), 'z')).toBe('z');
  });
});

describe('parameter classification without a DOM', () => {
  it('cssToHex returns empty without document and for empty input', () => {
    expect(cssToHex('')).toBe('');
    expect(cssToHex('#ff0000')).toBe('');
    expect(isColorParameter(param({ type: 'number' }))).toBe(false);
    expect(isColorParameter(param({ type: 'string', value: '#fff', defaultValue: '#000' }))).toBe(false);
  });
  it('detects measurement parameters by name', () => {
    expect(isMeasurementParameter(param({}))).toBe(true);
    expect(isMeasurementParameter(param({ name: 'wall_thickness', displayName: 'Wall Thickness' }))).toBe(true);
    expect(isMeasurementParameter(param({ name: 'branch_length', displayName: 'Branch Length' }))).toBe(true);
    expect(isMeasurementParameter(param({ name: 'base_radius_mm', displayName: 'Base Radius Mm' }))).toBe(true);
    expect(isMeasurementParameter(param({ name: 'reach', displayName: 'Reach', description: 'Reach in mm' }))).toBe(true);
  });
  it('never labels dimensionless factors as mm', () => {
    for (const [name, displayName] of [
      ['size_factor', 'Size Factor'],
      ['branch_length_ratio', 'Branch Length Ratio'],
      ['scale', 'Scale'],
      ['hole_count', 'Hole Count'],
      ['branch_angle', 'Branch Angle'],
      ['profile_strength', 'Profile Strength'],
      ['$fn', 'Resolution'],
    ] as const) {
      expect(isMeasurementParameter(param({ name, displayName })), name).toBe(false);
    }
  });
});

describe('updateParameter and escaping', () => {
  it('updates each type', () => {
    expect(updateParameter('width = 1; // keep', param({ value: 3 }))).toContain('width = 3;');
    expect(updateParameter('flag = false;', param({ name: 'flag', type: 'boolean', value: true, defaultValue: false }))).toBe('flag = true;');
    expect(updateParameter('sizes = [1];', param({ name: 'sizes', type: 'number[]', value: [1, 2], defaultValue: [1] }))).toBe('sizes = [1,2];');
    expect(updateParameter('labels = ["a"];', param({ name: 'labels', type: 'string[]', value: ['b'], defaultValue: ['a'] }))).toBe('labels = ["b"];');
  });
  it('escapes helpers', () => {
    expect(escapeRegExp('a+b')).toBe('a\\+b');
    expect(escapeReplacement('$x')).toBe('$$x');
    expect(escapeQuotes('"x"')).toBe('\\"x\\"');
  });
});

const numeric: Parameter = {
  name: 'profile_strength',
  displayName: 'Profile Strength',
  type: 'number',
  value: 70,
  defaultValue: 70,
  range: { min: 0, max: 100, step: 5 },
};

describe('Customizer numeric values from input to OpenSCAD source', () => {
  it('keeps a valid Profile Strength and the declared slider range', () => {
    expect(calculateParameterRange(numeric)).toEqual({ min: 0, max: 100 });
    expect(calculateParameterStep(numeric)).toBe(5);
    expect(validateParameterValue(numeric, '85')).toBe(85);
    expect(updateParameterCore('profile_strength = 70; // [0:5:100]', { ...numeric, value: 85 }))
      .toBe('profile_strength = 85; // [0:5:100]');
  });

  it('never writes NaN or Infinity into the OpenSCAD source', () => {
    const code = 'profile_strength = 70; // [0:5:100]';
    for (const value of [NaN, Infinity, -Infinity, 'NaN', 'Infinity', '']) {
      const safe = validateParameterValue(numeric, value as number);
      expect(safe).toBe(70);
      const result = updateParameterCore(code, { ...numeric, value: value as number });
      expect(result).toBe(code);
      expect(result).not.toMatch(/\b(?:NaN|Infinity)\b/);
    }
  });

  it('rejects broken slider boundaries, falling back to finite values', () => {
    const broken: Parameter = {
      ...numeric,
      value: NaN,
      defaultValue: Infinity,
      range: { min: NaN, max: Infinity, step: 0 },
    };
    const { min, max } = calculateParameterRange(broken);
    const step = calculateParameterStep(broken);
    expect(Number.isFinite(min) && Number.isFinite(max) && min < max).toBe(true);
    expect(Number.isFinite(step) && step > 0).toBe(true);
    expect(Number.isFinite(Number(validateParameterValue(broken, NaN)))).toBe(true);
  });

  it('clamps out-of-range numeric input and preserves negative ranges', () => {
    expect(validateParameterValue(numeric, 125)).toBe(100);
    expect(validateParameterValue(numeric, -3)).toBe(0);
    const offset = { ...numeric, defaultValue: -2.5, range: { min: -10, max: 5, step: 0.25 } };
    expect(validateParameterValue(offset, '-3.5')).toBe(-3.5);
    expect(calculateParameterRange(offset)).toEqual({ min: -10, max: 5 });
    expect(calculateParameterStep(offset)).toBe(0.25);
  });

  it('changes string enums without touching other OpenSCAD declarations', () => {
    const code = [
      'body_profile = "uniform"; // [uniform,taper,spindle]',
      'profile_strength = 70; // [0:5:100]',
    ].join('\n');
    const enumParam: Parameter = {
      name: 'body_profile', displayName: 'Body Profile',
      type: 'string', value: 'spindle', defaultValue: 'uniform',
      options: [{ value: 'uniform' }, { value: 'taper' }, { value: 'spindle' }],
    };
    expect(updateParameterCore(code, enumParam)).toBe(
      code.replace('body_profile = "uniform"', 'body_profile = "spindle"'),
    );
  });
});

describe('explainParameterValue', () => {
  it('explains clamping instead of silently changing the value', () => {
    const p = param({ range: { min: 0, max: 36, step: 1 } });
    expect(explainParameterValue(p, '999')).toEqual({
      value: 36,
      notice: '999 is outside the allowed range 0–36, so 36 is used.',
    });
    expect(explainParameterValue(p, -5)).toEqual({
      value: 0,
      notice: '-5 is outside the allowed range 0–36, so 0 is used.',
    });
  });
  it('explains non-numeric input and stays quiet for valid values', () => {
    const p = param({ range: { min: 0, max: 36, step: 1 } });
    expect(explainParameterValue(p, 'abc').notice).toContain('Not a number');
    expect(explainParameterValue(p, '')).toEqual({
      value: 10,
      notice: 'Not a number — reset to 10.',
    });
    expect(explainParameterValue(p, '20')).toEqual({ value: 20, notice: null });
    expect(explainParameterValue(p, 36)).toEqual({ value: 36, notice: null });
  });
});
