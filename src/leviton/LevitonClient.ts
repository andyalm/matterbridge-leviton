import type { AnsiLogger } from 'matterbridge/logger';
import type { IotSwitch, LoginResponse, Residence, ResidentialPermission, SwitchCommand } from './types.js';

const BASE_URL = 'https://my.leviton.com/api';
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Leviton rejected the account's credentials. Retrying will not help and repeated
 * failures lock the account, so callers must stop instead of trying again.
 */
export class LevitonAuthError extends Error {}

const LOGIN_REJECTIONS: Record<number, string> = {
  401: 'Leviton rejected the email or password.',
  403: 'Leviton has locked the account after too many failed logins. Wait before trying again.',
  406: 'Two-factor authentication is enabled on the My Leviton account, which this plugin does not support.',
};

/** REST client for the My Leviton cloud API. */
export class LevitonClient {
  private session: LoginResponse | null = null;
  private pendingLogin: Promise<LoginResponse> | null = null;
  private loginRejection: LevitonAuthError | null = null;

  constructor(
    private readonly email: string,
    private readonly password: string,
    private readonly log: AnsiLogger,
  ) {}

  /** Returns the current login session, logging in first if there is none. */
  async getSession(): Promise<LoginResponse> {
    if (this.session) return this.session;
    // Share one login between concurrent callers
    this.pendingLogin ??= this.login().finally(() => {
      this.pendingLogin = null;
    });
    return this.pendingLogin;
  }

  /** Discards the current session and logs in again. */
  async refreshSession(): Promise<LoginResponse> {
    this.session = null;
    return this.getSession();
  }

  /** Lists every device in every residence the account can access. */
  async listSwitches(): Promise<IotSwitch[]> {
    const { userId } = await this.getSession();
    const permissions = await this.request<ResidentialPermission[]>('GET', `/Person/${userId}/residentialPermissions`);

    const residenceIds = new Set<number>();
    for (const permission of permissions) {
      if (permission.residenceId != null) residenceIds.add(permission.residenceId);
      if (permission.residentialAccountId != null) {
        const residences = await this.request<Residence[]>(
          'GET',
          `/ResidentialAccounts/${permission.residentialAccountId}/residences`,
        );
        for (const residence of residences) residenceIds.add(residence.id);
      }
    }

    const switches: IotSwitch[] = [];
    for (const residenceId of residenceIds) {
      switches.push(...(await this.request<IotSwitch[]>('GET', `/Residences/${residenceId}/iotSwitches`)));
    }
    return switches;
  }

  /** Sends a power and/or brightness change to a device. */
  async updateSwitch(id: number, command: SwitchCommand): Promise<void> {
    await this.request('PUT', `/IotSwitches/${id}`, command);
  }

  private async login(): Promise<LoginResponse> {
    // Never repeat a login Leviton has already rejected: repeated failures lock the account
    if (this.loginRejection) throw this.loginRejection;

    this.log.info('Logging in to My Leviton');
    const response = await this.send('POST', '/Person/login?include=user', {
      email: this.email,
      password: this.password,
    });

    const rejection = LOGIN_REJECTIONS[response.status];
    if (rejection) {
      this.loginRejection = new LevitonAuthError(rejection);
      throw this.loginRejection;
    }
    if (!response.ok) {
      throw new Error(`My Leviton login failed with HTTP ${response.status}`);
    }

    this.session = (await response.json()) as LoginResponse;
    return this.session;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let session = await this.getSession();
    let response = await this.send(method, path, body, session.id);

    if (response.status === 401) {
      this.log.info('My Leviton session expired, logging in again');
      session = await this.refreshSession();
      response = await this.send(method, path, body, session.id);
    }
    if (!response.ok) {
      throw new Error(`My Leviton request ${method} ${path} failed with HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  }

  private send(method: string, path: string, body?: unknown, token?: string): Promise<Response> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers.authorization = token;

    return fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }
}
