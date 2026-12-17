import type {Nullable} from 'types/sharedContracts.js';

const fahrenheitFactor = 1.8;
const fahrenheitOffset = 32;
const mphPerKmh = 0.621371;
const mmPerInch = 25.4;
const roundTo = (value: number, digits: number): number => Math.round(value * (10 ** digits)) / (10 ** digits);

export const celsiusToScale = (celsius: Nullable<number>, scale: 'F' | 'C'): Nullable<number> => {
  if (celsius === null) {
    return null;
  }
  return scale === 'F' ? roundTo((celsius * fahrenheitFactor) + fahrenheitOffset, 1) : celsius;
};

export const kmhToScale = (kmh: Nullable<number>, scale: 'F' | 'C'): Nullable<number> => {
  if (kmh === null) {
    return null;
  }
  return scale === 'F' ? roundTo(kmh * mphPerKmh, 0) : kmh;
};

export const mmToScale = (mm: Nullable<number>, scale: 'F' | 'C'): Nullable<number> => {
  if (mm === null) {
    return null;
  }
  return scale === 'F' ? roundTo(mm / mmPerInch, 2) : mm;
};
