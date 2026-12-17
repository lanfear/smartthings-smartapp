import type {IDevice, Nullable} from '../types/sharedContracts';

// house summary helpers for the Home page tiles - everything here leans on this house's naming conventions (floors
// come from Home Assistant, see floorFactory.ts): fans are '... Ceiling Fan' (their lights are '... Ceiling Fan Light'), and the current fridge/freezer sensors carry a
// ZS<n> tag ('Environment - Fridge - Kitchen ZS1') - the untagged ones are older sensors they replaced

// a fan is HA's fan.* entity type; location data cached from before kind was sent falls back to the name ('... Ceiling Fan',
// not '... Ceiling Fan Light')
export const isFan = (device: IDevice): boolean => (device.kind ? device.kind === 'fan' : /\bfan\b(?!\s*light)/i.test(device.label));

const applianceTag = /\bZS\d+\b/i;
const appliancePattern = /fridge|freezer|refrigerator|kegerator/i;

export const isApplianceSensor = (label: string): boolean => applianceTag.test(label) && appliancePattern.test(label);

export const isFreezerLabel = (label: string): boolean => /freezer/i.test(label);

/** 'Environment - Fridge - Kitchen ZS1' -> 'Kitchen Fridge', 'Environment - Kegerator - ZS5' -> 'Kegerator' */
export const getApplianceName = (label: string): string => {
  const parts = label.replace(applianceTag, '')
    .split(' - ')
    .map(p => p.trim())
    .filter(p => p && !/^environment$/i.test(p));
  return parts.length ? [...parts].reverse().join(' ') : label;
};

export const getApplianceIcon = (label: string): string => (/kegerator/i.test(label) ? '🍺' : isFreezerLabel(label) ? '🧊' : '🥛');

// above these the appliance gets a warning badge (FDA guidance is 40°F / 0°F - freezers swing a few degrees over 0
// while defrosting, so theirs has some headroom)
const warnAboveF = {fridge: 40, freezer: 10} as const;
const fahrenheitFactor = 1.8;
const fahrenheitOffset = 32;

export const isApplianceTooWarm = (label: string, value: Nullable<number>, unit: Nullable<string>): boolean => {
  if (value === null) {
    return false;
  }
  const fahrenheit = unit === 'C' ? (value * fahrenheitFactor) + fahrenheitOffset : value;
  return fahrenheit > (isFreezerLabel(label) ? warnAboveF.freezer : warnAboveF.fridge);
};
