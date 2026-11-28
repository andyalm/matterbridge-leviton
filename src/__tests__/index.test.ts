import { describe, it, expect, vi } from 'vitest';

vi.mock('matterbridge', () => import('./helpers/matterbridgeMock.js'));
vi.mock('matterbridge/logger', () => ({}));

import initializePlugin from '../index.js';
import { LevitonPlatform } from '../platform.js';
import { makeLogger } from './helpers/testUtils.js';

describe('initializePlugin', () => {
  it('is a function (not a class constructor)', () => {
    expect(typeof initializePlugin).toBe('function');
  });

  it('returns a LevitonPlatform instance', () => {
    const result = initializePlugin({} as never, makeLogger(), {} as never);
    expect(result).toBeInstanceOf(LevitonPlatform);
  });
});
