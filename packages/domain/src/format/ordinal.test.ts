import { describe, expect, it } from 'vitest';
import { ordinal } from './ordinal';

describe('ordinal', () => {
  it('ends in st, nd and rd for ones, twos and threes', () => {
    expect([1, 2, 3, 4, 21, 22, 23, 24, 101].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '21st',
      '22nd',
      '23rd',
      '24th',
      '101st',
    ]);
  });

  it('ends in th for the teens', () => {
    expect([10, 11, 12, 13, 111, 112, 113].map(ordinal)).toEqual([
      '10th',
      '11th',
      '12th',
      '13th',
      '111th',
      '112th',
      '113th',
    ]);
  });
});
