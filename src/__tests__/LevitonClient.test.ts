import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('matterbridge/logger', () => ({}));

import { LevitonAuthError, LevitonClient } from '../leviton/LevitonClient.js';
import { makeLogger, makeSwitch } from './helpers/testUtils.js';

const API = 'https://my.leviton.com/api';

interface FakeResponse {
  status: number;
  body?: unknown;
}
type Route = FakeResponse | (() => FakeResponse);

/** Routes keyed by "METHOD path". Reassign entries in a test to change Leviton's behaviour. */
let routes: Record<string, Route>;
let requests: { method: string; path: string; headers: Record<string, string>; body: unknown }[];

function requestsTo(key: string) {
  return requests.filter((request) => `${request.method} ${request.path}` === key);
}

beforeEach(() => {
  requests = [];
  routes = {
    'POST /Person/login?include=user': { status: 200, body: { id: 'token-1', userId: 'user-1', ttl: 3600 } },
    'GET /Person/user-1/residentialPermissions': { status: 200, body: [{ residentialAccountId: 11 }] },
    'GET /ResidentialAccounts/11/residences': { status: 200, body: [{ id: 21 }] },
    'GET /Residences/21/iotSwitches': { status: 200, body: [makeSwitch({ id: 101 })] },
    'PUT /IotSwitches/101': { status: 200, body: {} },
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const path = url.replace(API, '');
      const method = init.method ?? 'GET';
      requests.push({
        method,
        path,
        headers: init.headers as Record<string, string>,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      });
      const route = routes[`${method} ${path}`] ?? { status: 404 };
      const { status, body } = typeof route === 'function' ? route() : route;
      return new Response(JSON.stringify(body ?? {}), { status });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeClient() {
  return new LevitonClient('me@example.com', 'secret', makeLogger());
}

describe('logging in to My Leviton', () => {
  it('sends the account email and password', async () => {
    await makeClient().getSession();
    expect(requestsTo('POST /Person/login?include=user')[0].body).toEqual({
      email: 'me@example.com',
      password: 'secret',
    });
  });

  it('logs in only once when several requests start together', async () => {
    const client = makeClient();
    await Promise.all([client.getSession(), client.getSession(), client.listSwitches()]);
    expect(requestsTo('POST /Person/login?include=user')).toHaveLength(1);
  });

  it.each([
    [401, /email or password/],
    [403, /locked the account/],
    [406, /Two-factor authentication/],
  ])('explains an HTTP %i rejection', async (status, message) => {
    routes['POST /Person/login?include=user'] = { status };
    const error = await makeClient()
      .getSession()
      .catch((err) => err);
    expect(error).toBeInstanceOf(LevitonAuthError);
    expect(error.message).toMatch(message);
  });

  it('never repeats a login Leviton rejected, to avoid locking the account', async () => {
    routes['POST /Person/login?include=user'] = { status: 401 };
    const client = makeClient();
    await expect(client.getSession()).rejects.toThrow(LevitonAuthError);
    await expect(client.listSwitches()).rejects.toThrow(LevitonAuthError);
    await expect(client.refreshSession()).rejects.toThrow(LevitonAuthError);
    expect(requestsTo('POST /Person/login?include=user')).toHaveLength(1);
  });

  it('allows another attempt after a temporary server error', async () => {
    routes['POST /Person/login?include=user'] = { status: 502 };
    const client = makeClient();
    await expect(client.getSession()).rejects.toThrow(/HTTP 502/);

    routes['POST /Person/login?include=user'] = { status: 200, body: { id: 'token-1', userId: 'user-1' } };
    await expect(client.getSession()).resolves.toMatchObject({ id: 'token-1' });
  });
});

describe('listing devices', () => {
  it('returns the devices in the account, sending the token as the authorization header', async () => {
    const switches = await makeClient().listSwitches();
    expect(switches.map((device) => device.id)).toEqual([101]);
    expect(requestsTo('GET /Residences/21/iotSwitches')[0].headers.authorization).toBe('token-1');
  });

  it('collects devices from every residence', async () => {
    routes['GET /ResidentialAccounts/11/residences'] = { status: 200, body: [{ id: 21 }, { id: 22 }] };
    routes['GET /Residences/22/iotSwitches'] = { status: 200, body: [makeSwitch({ id: 102 })] };
    const switches = await makeClient().listSwitches();
    expect(switches.map((device) => device.id)).toEqual([101, 102]);
  });

  it('includes a residence shared directly with the account, without listing it twice', async () => {
    routes['GET /Person/user-1/residentialPermissions'] = {
      status: 200,
      body: [{ residentialAccountId: 11 }, { residentialAccountId: null, residenceId: 21 }],
    };
    const switches = await makeClient().listSwitches();
    expect(switches).toHaveLength(1);
  });

  it('fails when Leviton returns an error', async () => {
    routes['GET /Residences/21/iotSwitches'] = { status: 500 };
    await expect(makeClient().listSwitches()).rejects.toThrow(/HTTP 500/);
  });
});

describe('controlling a device', () => {
  it('sends power and brightness together in one request', async () => {
    await makeClient().updateSwitch(101, { power: 'ON', brightness: 40 });
    const puts = requestsTo('PUT /IotSwitches/101');
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toEqual({ power: 'ON', brightness: 40 });
  });
});

describe('when the session expires', () => {
  it('logs in again and repeats the request with the new token', async () => {
    const client = makeClient();
    await client.getSession();

    let tokenNumber = 1;
    routes['POST /Person/login?include=user'] = () => ({
      status: 200,
      body: { id: `token-${++tokenNumber}`, userId: 'user-1' },
    });
    routes['PUT /IotSwitches/101'] = () =>
      requestsTo('PUT /IotSwitches/101').at(-1)!.headers.authorization === 'token-1'
        ? { status: 401 }
        : { status: 200, body: {} };

    await client.updateSwitch(101, { power: 'ON' });

    const puts = requestsTo('PUT /IotSwitches/101');
    expect(puts.map((put) => put.headers.authorization)).toEqual(['token-1', 'token-2']);
  });

  it('gives up after one retry instead of logging in repeatedly', async () => {
    routes['PUT /IotSwitches/101'] = { status: 401 };
    await expect(makeClient().updateSwitch(101, { power: 'ON' })).rejects.toThrow(/HTTP 401/);
    expect(requestsTo('POST /Person/login?include=user')).toHaveLength(2);
  });
});
