import React from 'react';
import {useDrag} from 'react-dnd';
import global, {readOnlyIcon, showControlCaptions} from '../constants/global';
import {createDragConfig, IDragAndDropType} from '../factories/dragAndDropFactory';
import {ControlContainer, ControlIcon, ControlLogo, ControlStatus} from '../factories/styleFactory';
import type {IActiveControl} from '../types/interfaces';
import type {IApp, Nullable} from '../types/sharedContracts';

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
      {app.readOnly && (
        <ControlIcon>
          {readOnlyIcon}
        </ControlIcon>
      )}
      <ControlLogo>
        🤖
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
