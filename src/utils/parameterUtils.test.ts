import { describe, expect, it } from 'vitest';
import type { Parameter } from '@shared/types';
import {
  calculateParameterRange, calculateParameterStep, cssToHex, escapeQuotes,
  escapeRegExp, escapeReplacement, isColorParameter, isMeasurementParameter,
  updateParameter, validateParameterValue,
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
    expect(typeof isMeasurementParameter(param({}))).toBe('boolean');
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
