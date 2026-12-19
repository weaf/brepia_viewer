import { describe, expect, it, vi } from 'vitest';
import type { Parameter } from '@shared/types';
import {
  cn, escapeQuotes, escapeRegExp, escapeReplacement, getDiffString,
  getInitials, updateParameter, validateRedirectUrlServer,
} from './utilsCore';

const param = (over: Partial<Parameter>): Parameter => ({
  name: 'width', displayName: 'Width', value: 10, defaultValue: 10, type: 'number', ...over,
});

describe('validateRedirectUrlServer', () => {
  const origin = 'https://viewer.example';
  it('allows relative and same-origin URLs', () => {
    expect(validateRedirectUrlServer('/model?x=1#y', origin)).toBe('/model?x=1#y');
    expect(validateRedirectUrlServer('https://viewer.example/a', origin)).toBe('/a');
  });
  it('rejects external, protocol-relative and missing input', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(validateRedirectUrlServer('https://evil.example/a', origin)).toBe('/');
    expect(validateRedirectUrlServer('//evil.example/a', origin)).toBe('/');
    expect(validateRedirectUrlServer(null, origin)).toBe('/');
    expect(validateRedirectUrlServer('/a', null, '/home')).toBe('/home');
    expect(validateRedirectUrlServer('%E0%A4%A', origin)).toBe('/');
  });
});

describe('escaping and initials', () => {
  it('escapes regexp, replacement and quotes', () => {
    expect(escapeRegExp('a.b*c')).toBe('a\\.b\\*c');
    expect(escapeReplacement('a$b')).toBe('a$$b');
    expect(escapeQuotes('say "hi"')).toBe('say \\"hi\\"');
  });
  it('derives initials with fallback', () => {
    expect(getInitials('Tony Test')).toBe('TT');
    expect(getInitials(null)).toBe('U');
  });
  it('merges class names', () => {
    expect(cn('px-2', false && 'hidden', 'px-4')).toBe('px-4');
  });
});

describe('updateParameter', () => {
  it('updates scalar and vector component preserving siblings', () => {
    expect(updateParameter('width = 10;', param({ value: 12 }))).toBe('width = 12;');
    expect(updateParameter('size = [1, 2, 3];', param({ name: 'size[1]', value: 9 })))
      .toBe('size = [1, 9, 3];');
  });
  it('updates strings with escaping', () => {
    expect(updateParameter('label = "a";', param({ name: 'label', type: 'string', value: 'b"c', defaultValue: 'a' })))
      .toBe('label = "b\\"c";');
  });
});

describe('getDiffString', () => {
  it('formats numeric, boolean and array diffs', () => {
    expect(getDiffString(param({ value: 12.26 }))).toBe('+2.3');
    expect(getDiffString(param({ value: 8 }))).toBe('-2');
    expect(getDiffString(param({ type: 'boolean', value: true, defaultValue: false }))).toBe('true');
    expect(getDiffString(param({ type: 'number[]', value: [1, 5], defaultValue: [1, 2] }))).toBe('+3');
    expect(getDiffString(param({ type: 'string[]', value: ['a', 'b'], defaultValue: ['a', 'c'] }))).toBe('b');
    expect(getDiffString(param({ type: 'boolean[]', value: [true], defaultValue: [false] }))).toBe('true');
  });
});
