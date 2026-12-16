import React from 'react';
import {useDrop} from 'react-dnd';
import global from '../constants/global';
import {createDropConfig, IDragAndDropType, type IDragAndDropItem} from '../factories/dragAndDropFactory';
import {ControlActionContainer, ActionLogo, ActionStatus} from '../factories/styleFactory';
import executeDeviceCommand from '../operations/executeDeviceCommand';
import {useDeviceData} from '../store/DeviceContextStore';

const ActionDeviceOff: React.FC<IDeviceOffActionProps> = ({words}) => {
  const deviceData = useDeviceData();

  const onDrop = async (item: IDragAndDropItem): Promise<IDragAndDropItem> => {
    if (item.type === IDragAndDropType.Device) {
      await executeDeviceCommand(item.id, 'switch', 'off');
    } else if (item.type === IDragAndDropType.Power) {
      // read-only switches are left alone
      const roomSwitches = deviceData.switches.filter(d => d.roomId === item.id && !d.readOnly);
      // TODO: this can be a single call if we expose the API properly
      await Promise.all(roomSwitches.map(s => executeDeviceCommand(s.deviceId, 'switch', 'off')));
    }
    return item;
  };

  const [collectedProps, drop] = useDrop(() => createDropConfig(onDrop, [IDragAndDropType.Power, IDragAndDropType.Device]));

  const leftControl = (
    <ControlActionContainer
      rgb={global.palette.control.rgb.inactive}
      ref={node => {
        drop(node);
      }}
      {...collectedProps}
    >
      <ActionLogo>
        ❎
      </ActionLogo>
      <ActionStatus>
        {words}
      </ActionStatus>
    </ControlActionContainer>
  );

  return leftControl;
};

export interface IDeviceOffActionProps {
  words: string;
}

export default ActionDeviceOff;
