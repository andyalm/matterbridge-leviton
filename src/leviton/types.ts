/** Response from `POST /Person/login`. The whole object is also the websocket auth token. */
export interface LoginResponse {
  /** The access token, sent as the raw `authorization` header. */
  id: string;
  userId: string;
  ttl?: number;
  [key: string]: unknown;
}

export type Power = 'ON' | 'OFF';

/** A device record from the My Leviton API. Every device type is an "IotSwitch". */
export interface IotSwitch {
  id: number;
  name: string;
  model: string;
  serial?: string;
  mac?: string;
  version?: string;
  power: Power;
  /** 1-100. Only meaningful for dimmers. */
  brightness?: number;
  minLevel?: number;
  maxLevel?: number;
  /** False when the device has lost its connection to Leviton's cloud. */
  connected?: boolean;
}

/** The state fields this plugin tracks. Push notifications and polls both produce this shape. */
export type SwitchState = Partial<Pick<IotSwitch, 'power' | 'brightness' | 'connected'>>;

/** Body of `PUT /IotSwitches/{id}`. */
export interface SwitchCommand {
  power?: Power;
  brightness?: number;
}

export interface ResidentialPermission {
  residentialAccountId?: number | null;
  residenceId?: number | null;
}

export interface Residence {
  id: number;
}

export type SocketMessage =
  | { type: 'challenge' }
  | { type: 'status'; status: string }
  | { type: 'notification'; notification: { modelId: number; data: SwitchState } };
