// the parts of Home Assistant's websocket/REST responses we read - not complete, see the HA developer docs for the rest.
// entity states use the HassEntity type from home-assistant-js-websocket
import type {Nullable} from './sharedContracts';

// config/area_registry/list
export interface IHaArea {
  area_id: string;
  name: string;
  floor_id: Nullable<string>;
}

// config/device_registry/list
export interface IHaDevice {
  id: string;
  area_id: Nullable<string>;
}

// config/entity_registry/list
export interface IHaEntityEntry {
  entity_id: string;
  device_id: Nullable<string>;
  area_id: Nullable<string>; // set only when the entity overrides its device's area
  name: Nullable<string>; // set by the user
  original_name: Nullable<string>; // set by the integration
  entity_category: Nullable<'config' | 'diagnostic'>;
  hidden_by: Nullable<string>;
  disabled_by: Nullable<string>;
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
