import React from 'react';
import {useDrag} from 'react-dnd';
import global, {showControlCaptions} from '../constants/global';
import {createDragConfig, IDragAndDropType} from '../factories/dragAndDropFactory';
import {ControlContainer, ControlLogo, ControlStatus} from '../factories/styleFactory';
import type {IActiveControl} from '../types/interfaces';
import type {IApp, Nullable} from '../types/sharedContracts';
import CornerIcons, {holidayLogo, labelIcons} from './CornerIcons';

const SmartApp: React.FC<ISmartAppProps> = ({app, isRuleEnabled, setActiveDevice}) => {
  const [collected, drag] = useDrag(() => (createDragConfig(IDragAndDropType.App, app.installedAppId, app.displayName, !app.readOnly)));

  return (
    <ControlContainer
      ref={node => {
        drag(node);
      }}
      {...collected}
      isReadOnly={!!app.readOnly}
      rgb={isRuleEnabled ? `${global.palette.control.rgb.app}` : `${global.palette.control.rgb.inactive}`}
      onMouseEnter={() => setActiveDevice({name: app.displayName, id: app.installedAppId})}
      onMouseLeave={() => setActiveDevice(null)}
      onTouchStart={() => setActiveDevice({name: app.displayName, id: app.installedAppId})}
      onTouchEnd={() => setActiveDevice(null)}
    >
      <CornerIcons icons={labelIcons(app)} />
      <ControlLogo>
        {holidayLogo(app, '🤖')}
      </ControlLogo>
      {showControlCaptions && (
        <ControlStatus>
          RuleSet
        </ControlStatus>
      )}
    </ControlContainer>
  );
};

export interface ISmartAppProps {
  app: IApp;
  isRuleEnabled: boolean;
  setActiveDevice: (value: Nullable<IActiveControl>) => void;
}

export default SmartApp;
