import React from 'react';
import {useDrag} from 'react-dnd';
import global, {fanIcon, haIconEmoji, lightIcon, linkIcon, offlineIcon, showControlCaptions, unknownStateIcon} from '../constants/global';
import {createDragConfig, IDragAndDropType} from '../factories/dragAndDropFactory';
import {isFan} from '../factories/houseFactory';
import {ControlContainer, ControlLogo, ControlStatus} from '../factories/styleFactory';
import type {IActiveControl} from '../types/interfaces';
import type {IDevice, Nullable} from '../types/sharedContracts';
import CornerIcons, {holidayLogo, labelIcons} from './CornerIcons';

// HA's states for a device it can't reach or read. the tile shows ❔ for its icon, ⚠️ in its corner and '?' as its
// caption (the full word doesn't fit)
const offlineStates = ['unavailable', 'unknown'];
const isOffline = (device: IDevice): boolean => offlineStates.includes(device.value);
const statusText = (device: IDevice): string => (isOffline(device) ? '?' : device.value);
// the tile's main icon: ❔ while unreachable, else its own
const stateLogo = (device: IDevice, logo: string): string => (isOffline(device) ? unknownStateIcon : logo);
const offlineIcons = (device: IDevice): string[] => (isOffline(device) ? [offlineIcon] : []);

const Device: React.FC<IDeviceProps> = ({device, deviceType, setActiveDevice, isLocked, isLinkedActive, isLockedActive}) => {
  const [collected, drag] = useDrag(() => (createDragConfig(IDragAndDropType.Device, device.deviceId, device.label, !device.readOnly)));

  return deviceType === 'Switch' ? (
    <ControlContainer
      ref={node => {
        drag(node);
      }}
      {...collected}
      isReadOnly={!!device.readOnly}
      rgb={device.value === 'on' ? isLocked ? `${global.palette.control.rgb.locked}` : `${global.palette.control.rgb.switch}` : `${global.palette.control.rgb.inactive}`}
      onMouseEnter={() => setActiveDevice({name: device.label || device.deviceId, id: device.deviceId})}
      onMouseLeave={() => setActiveDevice(null)}
      onTouchStart={() => setActiveDevice({name: device.label || device.deviceId, id: device.deviceId})}
      onTouchEnd={() => setActiveDevice(null)}
      isLinkedActive={isLinkedActive}
      isLockedActive={isLockedActive}
    >
      {/* <span>{t('dashboard.switch.header.deviceId')}: {device.deviceId}</span> */}
      <ControlLogo>
        {stateLogo(device, holidayLogo(device, (device.haIcon ? haIconEmoji[device.haIcon] : null) ?? (isFan(device) ? fanIcon : lightIcon)))}
      </ControlLogo>
      {showControlCaptions && (
        <ControlStatus>
          {statusText(device)}
        </ControlStatus>
      )}
      <CornerIcons icons={[...offlineIcons(device), ...(isLocked ? [linkIcon] : []), ...labelIcons(device)]} />
    </ControlContainer>
  ) : deviceType === 'Lock' ? (
    <ControlContainer
      ref={node => {
        drag(node);
      }}
      {...collected}
      isReadOnly={!!device.readOnly}
      rgb={`${global.palette.control.rgb.inactive}`}
      onMouseEnter={() => setActiveDevice({name: device.label || device.deviceId, id: device.deviceId})}
      onMouseLeave={() => setActiveDevice(null)}
      onTouchStart={() => setActiveDevice({name: device.label || device.deviceId, id: device.deviceId})}
      onTouchEnd={() => setActiveDevice(null)}
    >
      {/* <span>{t('dashboard.lock.header.deviceId')}: {device.deviceId}</span> */}
      <CornerIcons icons={[...offlineIcons(device), ...labelIcons(device, true)]} />
      <ControlLogo>
        {stateLogo(device, device.value === 'locked' ? '🔒' : '🔓')}
      </ControlLogo>
      {showControlCaptions && (
        <ControlStatus>
          {statusText(device)}
        </ControlStatus>
      )}
    </ControlContainer>
  ) : (
    <ControlContainer
      ref={node => {
        drag(node);
      }}
      {...collected}
      isReadOnly={!!device.readOnly}
      rgb={device.value === 'active' ? `${global.palette.control.rgb.motion}` : `${global.palette.control.rgb.inactive}`}
      onMouseEnter={() => setActiveDevice({name: device.label || device.deviceId, id: device.deviceId})}
      onMouseLeave={() => setActiveDevice(null)}
      onTouchStart={() => setActiveDevice({name: device.label || device.deviceId, id: device.deviceId})}
      onTouchEnd={() => setActiveDevice(null)}
      isLinkedActive={isLinkedActive}
      isLockedActive={isLockedActive}
    >
      {/* <span>{t('dashboard.motion.header.deviceId')}: {device.deviceId}</span> */}
      <CornerIcons icons={[...offlineIcons(device), ...labelIcons(device, true)]} />
      <ControlLogo>
        {stateLogo(device, device.value === 'active' ? '🏃' : '🧍')}
      </ControlLogo>
      {showControlCaptions && (
        <ControlStatus>
          {statusText(device)}
        </ControlStatus>
      )}
    </ControlContainer>
  );
};

export type DeviceType = 'Switch' | 'Lock' | 'Motion';

export interface IDeviceProps {
  device: IDevice;
  deviceType: DeviceType;
  setActiveDevice: (value: Nullable<IActiveControl>) => void;
  isLocked?: boolean;
  isLinkedActive?: boolean;
  isLockedActive?: boolean;
}

export default Device;
