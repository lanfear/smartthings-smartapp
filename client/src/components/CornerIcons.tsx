import React from 'react';
import {holidayIcon, readOnlyIcon} from '../constants/global';
import {ControlIcon} from '../factories/styleFactory';

interface ILabelled {
  readOnly?: boolean;
  holiday?: boolean;
}

/**
 * The corner icons an item's HA labels add: read-only, and holiday only on tiles whose main icon is their state (locks,
 * motion) - elsewhere the holiday tree takes the main icon's place instead (see holidayLogo).
 */
export const labelIcons = (item: ILabelled, holidayInCorner = false): string[] => [
  ...(item.readOnly ? [readOnlyIcon] : []),
  ...(holidayInCorner && item.holiday ? [holidayIcon] : [])
];

/** a tile's main icon: the holiday tree for a holiday-labelled item, else its own */
export const holidayLogo = (item: ILabelled, logo: string): string => (item.holiday ? holidayIcon : logo);

/** a tile's corner icons, spread along its top edge; nothing when there are none */
const CornerIcons: React.FC<ICornerIconsProps> = ({icons}) => (icons.length > 0 ? (
  <ControlIcon>
    {icons.map(icon => (
      <span key={icon}>
        {icon}
      </span>
    ))}
  </ControlIcon>
) : null);

export interface ICornerIconsProps {
  icons: string[];
}

export default CornerIcons;
