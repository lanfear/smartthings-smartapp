import React, {useEffect, useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useLocation} from 'react-router-dom';
import styled from 'styled-components';
import global from '../constants/global';
import {
  energyGroups,
  getSeriesLabel,
  historyRanges,
  msPerHour,
  type IEnergyMeasurementType,
  type IHistoryRange
} from '../factories/measurementFactory';
import {readStorage, writeStorage} from '../factories/storageFactory';
import {DashboardChipToggle, DashboardTitle} from '../factories/styleFactory';
import {useDeviceData, useLocationIdParam} from '../store/DeviceContextStore';
import {useMeasurementHistoryStore, useMeasurementStore, type IMeasurementHistoryStore, type IMeasurementStore} from '../store/MeasurementContextStore';
import type {IMeasurementReading, IResponseMeasurementHistory} from '../types/sharedContracts';
import LocationRequiredHint from './LocationRequiredHint';
import MeasurementGroupSection from './MeasurementGroupSection';

const rangeStorageKey = 'energy-range';

const PageScroll = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-bottom: 1rem;
`;

const FilterRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
`;

// a different range is still on screen while the new one loads - sections hold it, faded, rather than flashing empty
const isShowingStaleRange = (history: IResponseMeasurementHistory | undefined, isValidating: boolean, range: IHistoryRange): boolean => isValidating
  && !!history
  && Math.round((history.until - history.since) / msPerHour) !== range.hours;

/** power and the solar/battery system over time: plugs, the Powerwall's flows and charge, and each solar panel (see energyGroups) */
const DashboardEnergy: React.FC = () => {
  const {t} = useTranslation();
  useLocationIdParam();
  const deviceData = useDeviceData();
  const [range, setRange] = useState<IHistoryRange>(() => historyRanges.find(r => r.id === readStorage<string>(rangeStorageKey)) ?? historyRanges[1]);

  useEffect(() => {
    writeStorage(rangeStorageKey, range.id);
  }, [range]);

  const historyOptions = {hours: range.hours, bucketMinutes: range.bucketMinutes};
  // one explicit call per measurement (hooks can't run in a loop) - `satisfies` fails the build if one is missing here
  const currentByMeasurement = {
    power: useMeasurementStore('power'),
    powerFlow: useMeasurementStore('powerFlow'),
    solarPanels: useMeasurementStore('solarPanels'),
    batteryCharge: useMeasurementStore('batteryCharge'),
    batteryReserve: useMeasurementStore('batteryReserve')
  } satisfies Record<IEnergyMeasurementType, IMeasurementStore>;
  const historyByMeasurement = {
    power: useMeasurementHistoryStore('power', historyOptions),
    powerFlow: useMeasurementHistoryStore('powerFlow', historyOptions),
    solarPanels: useMeasurementHistoryStore('solarPanels', historyOptions),
    batteryCharge: useMeasurementHistoryStore('batteryCharge', historyOptions),
    batteryReserve: useMeasurementHistoryStore('batteryReserve', historyOptions)
  } satisfies Record<IEnergyMeasurementType, IMeasurementHistoryStore>;

  // memoized on the stores' own (stable) data so a section only rebuilds its chart when its own data changes
  const powerReadings = currentByMeasurement.power.measurementData.readings;
  const powerFlowReadings = currentByMeasurement.powerFlow.measurementData.readings;
  const solarPanelsReadings = currentByMeasurement.solarPanels.measurementData.readings;
  const batteryChargeReadings = currentByMeasurement.batteryCharge.measurementData.readings;
  const batteryReserveReadings = currentByMeasurement.batteryReserve.measurementData.readings;
  const readingsByMeasurement = useMemo(() => ({
    power: powerReadings,
    powerFlow: powerFlowReadings,
    solarPanels: solarPanelsReadings,
    batteryCharge: batteryChargeReadings,
    batteryReserve: batteryReserveReadings
  } satisfies Record<IEnergyMeasurementType, IMeasurementReading[]>), [powerReadings, powerFlowReadings, solarPanelsReadings, batteryChargeReadings, batteryReserveReadings]);
  const readingsByGroup = useMemo(() => new Map(energyGroups.map(group => [
    group.id,
    readingsByMeasurement[group.measurement].filter(r => group.includes(getSeriesLabel(r)))
  ])), [readingsByMeasurement]);

  // reference lines (the backup reserve) only need their history - the groups' own measurements get theirs per section below
  const batteryReserveHistory = historyByMeasurement.batteryReserve.historyData;
  const referencesByGroup = useMemo(() => {
    const referenceHistory: Partial<Record<IEnergyMeasurementType, IResponseMeasurementHistory>> = {batteryReserve: batteryReserveHistory};
    return new Map(energyGroups.map(group => [
      group.id,
      (group.references ?? []).map(ref => ({...ref, readings: readingsByMeasurement[ref.measurement], history: referenceHistory[ref.measurement] ?? null}))
    ]));
  }, [readingsByMeasurement, batteryReserveHistory]);

  const roomNames = useMemo(() => new Map(deviceData.rooms.map(r => [r.roomId, r.name])), [deviceData.rooms]);

  // jump to the section named in the URL hash (see DashboardClimate, which this follows), once its data is in
  const {hash, key: navigationKey} = useLocation();
  const anchor = hash.slice(1);
  const historyLoaded = Object.values(historyByMeasurement).every(h => !!h.historyData);
  const anchorSectionReady = !!deviceData.locationId && historyLoaded && energyGroups.some(g => g.anchor === anchor && (readingsByGroup.get(g.id)?.length ?? 0) > 0);
  useEffect(() => {
    if (anchorSectionReady) {
      document.getElementById(anchor)?.scrollIntoView({behavior: 'smooth', block: 'start'});
    }
  }, [anchor, anchorSectionReady, navigationKey]);

  if (!deviceData.locationId) {
    return <LocationRequiredHint sectionName={t('dashboard.energy.sectionName')} />;
  }

  return (
    <>
      <DashboardTitle>
        {t('dashboard.energy.sectionName')}
      </DashboardTitle>
      <PageScroll>
        <FilterRow
          role="group"
          aria-label={t('dashboard.climate.filter.range')}
        >
          {historyRanges.map(r => (
            <DashboardChipToggle
              key={r.id}
              selected={r.id === range.id}
              aria-pressed={r.id === range.id}
              rgb={global.palette.control.rgb.climate}
              onClick={() => {
                setRange(r);
              }}
            >
              {t(`dashboard.climate.range.${r.id}`)}
            </DashboardChipToggle>
          ))}
        </FilterRow>

        {energyGroups.map(group => {
          const data = historyByMeasurement[group.measurement];
          const readings = readingsByGroup.get(group.id) ?? [];
          if (!readings.length) {
            return null;
          }
          return (
            <MeasurementGroupSection
              key={group.id}
              group={group}
              readings={readings}
              history={data.historyData ?? null}
              references={referencesByGroup.get(group.id) ?? []}
              range={range}
              roomNames={roomNames}
              dimmed={isShowingStaleRange(data.historyData, data.isValidating, range)}
              readingsSettled={!currentByMeasurement[group.measurement].isValidating}
            />
          );
        })}
      </PageScroll>
    </>
  );
};

export default DashboardEnergy;
