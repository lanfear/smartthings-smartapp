// toggle off to experiment with icon-only tiles - hides the status captions (on/off/active, 'power', 'RuleSet',
// rule time ranges) on Device/Power/Rule/SmartApp; device/scene labels are unaffected by this flag.
// the explicit `: boolean` annotation is required, not redundant - a bare `const x = true` keeps the literal
// type `true`, which would trip @typescript-eslint/no-unnecessary-condition at every call site
// eslint-disable-next-line @typescript-eslint/no-inferrable-types
export const showControlCaptions: boolean = true;

// corner icon on tiles that are read-only on the dashboard (the DashboardReadOnly label in Home Assistant)
export const readOnlyIcon = '🛡️';
// corner icon on tiles with the Holiday label
export const holidayIcon = '🎄';
// corner icon on a light an active rule is controlling, and on that rule: the two ends of one link
export const linkIcon = '🔗';
// an unreachable device: its corner icon, and its main icon in place of its state (which HA doesn't know)
export const offlineIcon = '⚠️';
export const unknownStateIcon = '❔';
// switch tile icons by HA entity type (the Home tile's fan count uses the same fan)
export const lightIcon = '💡';
export const fanIcon = '🌀';
// switch tile icons for some of the icons HA gives entities (Material Design Icon names) - these win over the entity
// type, so setting an entity's icon in HA changes its tile. Add one here to recognise another
export const haIconEmoji: Record<string, string> = {
  'mdi:water': '💧',
  'mdi:water-off': '💧',
  'mdi:sprinkler': '💧',
  'mdi:sprinkler-variant': '💧',
  'mdi:fan': fanIcon,
  'mdi:ceiling-fan': fanIcon
};

const devicesPerRow = 5;
const deviceWidth = '3.5rem';
const deviceGridGap = '0.125rem';
const roomPadding = '0.85rem';
// narrowest room card that still fits devicesPerRow grid columns (each column's min is deviceWidth) plus the gaps between
// them, the card padding, GlassPanel's 1px border on each side, and 1px slack so sub-pixel rounding never drops a column
const minRoomSize = `calc(${devicesPerRow} * ${deviceWidth} + ${devicesPerRow - 1} * ${deviceGridGap} + 2 * ${roomPadding} + 3px)`;

export default {
  rule: {
    default: {
      switchLevelRate: 20
    }
  },
  measurements: {
    dashboardGridGap: '0.625rem',
    deviceWidth: deviceWidth,
    deviceMargin: '0.125rem',
    deviceGridGap: deviceGridGap,
    devicesPerRow: devicesPerRow,
    controlsContainerWidth: '3.75rem',
    roomPadding: roomPadding,
    minRoomSize: minRoomSize
  },
  palette: {
    control: {
      alpha: '66',
      rgb: {
        inactive: 'cccccc',
        power: 'E3E624',
        switch: 'E3E624',
        motion: '32E624',
        rule: 'E68C24',
        app: 'E68C24',
        scene: '24AAE6',
        locked: 'E65E24',
        floor: 'F35506',
        climate: '2A78D6'
      }
    }
  },
  // shared "glass" visual language tokens - reused across GlassPanel/GlassPill/ControlContainer in styleFactory.tsx
  // and the tiles/badges in Room.tsx
  borderRadius: {
    sm: '12px',
    md: '16px',
    lg: '20px',
    circle: '50%'
  },
  blur: {
    sm: 'blur(5px)',
    md: 'blur(10px)',
    lg: 'blur(20px) saturate(1.2)'
  },
  transitions: {
    smooth: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
  },
  shadows: {
    panel: '0 8px 32px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
    pill: '0 4px 16px rgba(0, 0, 0, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.15), inset 0 0 0 1px rgba(255, 255, 255, 0.1)',
    pillHover: '0 6px 20px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 0 0 1px rgba(255, 255, 255, 0.15)',
    badge: '0 3px 10px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.4)',
    badgeHover: '0 4px 14px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.5)',
    tile: '0 4px 16px rgba(0, 0, 0, 0.1), 0 8px 32px rgba(31, 38, 135, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.1)',
    tileHover: '0 6px 20px rgba(0, 0, 0, 0.12), 0 12px 40px rgba(31, 38, 135, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.15)',
    tileActive: '0 2px 8px rgba(0, 0, 0, 0.1), 0 4px 16px rgba(31, 38, 135, 0.15)'
  },
  httpStatusCode: {
    notFound: 404
  },
  zIndex: {
    header: 10
  },
  routing: {
    dashboardSegment: 'dashboard'
  },
  weather: {
    // the Home weather card's details link. a city page needs the state too (/weather/us/<state>/<city>), which
    // SmartThings doesn't give us - only the city - so it's set here rather than built from the location
    detailUrl: 'https://www.wunderground.com/weather/us/mi/okemos'
  }
} as const;
