import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import global from '../constants/global';
import {
  DashboardTitle,
  DashboardSubTitle,
  DashboardCardGrid,
  DashboardCard,
  DashboardCardTitle,
  DashboardCardBody,
  DashboardCardField,
  DashboardCardFieldLabel,
  DashboardCardFieldValue,
  DashboardCardActions,
  DashboardActionButton
} from '../factories/styleFactory';
import executeScene from '../operations/executeScene';
import {getSceneRoomIds, revalidateDeviceDataForLocation, useDeviceData, useLocationIdParam} from '../store/DeviceContextStore';
import type {IRoom, Nullable} from '../types/sharedContracts';
import LocationRequiredHint from './LocationRequiredHint';

// rooms are named 'Floor - Room' throughout this app (see Room.tsx) - show just the room part; a scene's room is its HA area
const getRoomDisplayName = (room: IRoom): string => {
  const roomParts = room.name.split(' - ');
  return roomParts.length > 1 ? roomParts[1] : roomParts[0];
};

const DashboardScenes: React.FC = () => {
  const {t} = useTranslation();
  useLocationIdParam();
  const deviceData = useDeviceData();
  const [executingSceneId, setExecutingSceneId] = useState<Nullable<string>>(null);

  if (!deviceData.locationId) {
    return <LocationRequiredHint sectionName={t('dashboard.scene.sectionName')} />;
  }

  const handleExecuteScene = async (sceneId: string): Promise<void> => {
    setExecutingSceneId(sceneId);
    try {
      await executeScene(deviceData.locationId, sceneId);
      await revalidateDeviceDataForLocation(deviceData.locationId);
    } finally {
      setExecutingSceneId(null);
    }
  };

  return (
    <>
      <DashboardTitle>
        {t('dashboard.scene.sectionName')}
      </DashboardTitle>
      <DashboardSubTitle>
        {deviceData.locationId}
      </DashboardSubTitle>
      <DashboardCardGrid>
        {deviceData.scenes.map(s => (
          <DashboardCard key={`scene-${s.sceneId}`}>
            <DashboardCardTitle>
              {s.sceneName}
            </DashboardCardTitle>
            <DashboardCardBody>
              <DashboardCardField>
                <DashboardCardFieldLabel>
                  {t('dashboard.scene.header.sceneId')}
                </DashboardCardFieldLabel>
                <DashboardCardFieldValue>
                  {s.sceneId}
                </DashboardCardFieldValue>
              </DashboardCardField>
              <DashboardCardField>
                <DashboardCardFieldLabel>
                  {t('dashboard.scene.header.rooms')}
                </DashboardCardFieldLabel>
                <DashboardCardFieldValue>
                  {deviceData.rooms.filter(r => getSceneRoomIds(s).includes(r.roomId)).map(getRoomDisplayName).join(', ')}
                </DashboardCardFieldValue>
              </DashboardCardField>
            </DashboardCardBody>
            <DashboardCardActions>
              <DashboardActionButton
                rgb={global.palette.control.rgb.scene}
                disabled={executingSceneId === s.sceneId || !!s.readOnly}
                onClick={() => {
                  void handleExecuteScene(s.sceneId);
                }}
              >
                {executingSceneId === s.sceneId ? t('dashboard.scene.action.executing') : `▶ ${t('dashboard.scene.action.execute')}`}
              </DashboardActionButton>
            </DashboardCardActions>
          </DashboardCard>
        ))}
      </DashboardCardGrid>
    </>
  );
};

export default DashboardScenes;
