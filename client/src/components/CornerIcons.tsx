import React from 'react';
import {holidayIcon, readOnlyIcon} from '../constants/global';
import {ControlIcon} from '../factories/styleFactory';

/** the corner icons an item's HA labels add: read-only, holiday */
export const labelIcons = (item: {readOnly?: boolean; holiday?: boolean}): string[] => [
  ...(item.readOnly ? [readOnlyIcon] : []),
  ...(item.holiday ? [holidayIcon] : [])
];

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
