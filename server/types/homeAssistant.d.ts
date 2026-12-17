// the parts of Home Assistant's websocket/REST responses we read - not complete, see the HA developer docs for the rest.
import type {HassEntity} from 'home-assistant-js-websocket';
import type {Nullable} from './sharedContracts.js';

// an entity's state. the library's type predates last_reported (HA 2024.3): when the entity last reported, even an
// unchanged value
export type IHaState = HassEntity & {last_reported?: string};

// config/area_registry/list
export interface IHaArea {
  area_id: string;
  name: string;
  floor_id: Nullable<string>;
  labels: string[]; // label ids
}

// config/floor_registry/list
export interface IHaFloor {
  floor_id: string;
  name: string;
  level: Nullable<number>;
}

// config/label_registry/list
export interface IHaLabel {
  label_id: string;
  name: string;
}

// config/device_registry/list
export interface IHaDevice {
  id: string;
  area_id: Nullable<string>;
  labels: string[]; // label ids
}

// config/entity_registry/list
export interface IHaEntityEntry {
  id: string; // the registry's own id for the entity: unlike entity_id, it doesn't change when the entity is renamed
  entity_id: string;
  device_id: Nullable<string>;
  area_id: Nullable<string>; // set only when the entity overrides its device's area
  name: Nullable<string>; // set by the user
  original_name: Nullable<string>; // set by the integration
  entity_category: Nullable<'config' | 'diagnostic'>;
  hidden_by: Nullable<string>;
  disabled_by: Nullable<string>;
  labels: string[]; // label ids
  platform: string; // the integration, eg. 'mqtt', 'powerwall'
  translation_key: Nullable<string>; // the integration's own name for the entity's role, eg. 'load_instant_power'
}

// a blueprint input, or a section of inputs (which nests its own `input`)
export interface IHaBlueprintInput {
  name?: string;
  default?: unknown;
  input?: Record<string, IHaBlueprintInput>;
}

// blueprint/list, keyed by path (relative to the blueprints/<domain> folder)
export type IHaBlueprintList = Record<string, {
  metadata?: {
    name: string;
    source_url?: string;
    input?: Record<string, IHaBlueprintInput>;
  };
}>;

// /api/config/automation/config/<id> - only the inputs that differ from the blueprint's defaults are stored
export interface IHaAutomationConfig {
  id: string;
  alias?: string;
  use_blueprint?: {
    path: string;
    input?: Record<string, unknown>;
  };
}

// a duration selector's value - HA stores it as an object, but accepts 'HH:MM:SS' too
export type IHaDuration = string | {days?: number; hours?: number; minutes?: number; seconds?: number};
