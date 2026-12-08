import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Larasopp from "../src";
import { FakeWebSocket } from "./FakeWebSocket";

type TChannels = {
	news: { Posted: { title: string } };
	'private-orders.5': { OrderShipped: { id: number }; 'client-note': { text: string } };
	'presence-room.1': { 'client-typing': { user: string } };
};
type TUser = { id: number; name: string };

const create = (config: Partial<ConstructorParameters<typeof Larasopp>[0]> = {}) =>
	new Larasopp<TChannels, TUser>({ host: 'ws://server', token: 'token-ann', ...config });

beforeEach(() => {
	FakeWebSocket.reset();
	vi.stubGlobal('WebSocket', FakeWebSocket);
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('connecting', () => {
	it('sends the token in the first message, not in the URL', () => {
		create().connect();
		const ws = FakeWebSocket.last;
		expect(ws.url).toBe('ws://server');

		ws.open();
		expect(ws.sent).toEqual([{ token: 'token-ann' }]);
	});

	it('does not connect without a token', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		create({ token: undefined }).connect();
		expect(FakeWebSocket.instances).toHaveLength(0);
		expect(warn).toHaveBeenCalled();
	});

	it('takes the token given to connect()', () => {
		create({ token: undefined }).connect('token-bob');
		FakeWebSocket.last.open();
		expect(FakeWebSocket.last.sent).toEqual([{ token: 'token-bob' }]);
	});

	it('is ready once the server answered the socket id', () => {
		const client = create();
		const ready = vi.fn();
		client.addListener('ready', ready);
		client.connect();

		FakeWebSocket.last.open();
		expect(client.status).toBe(true);
		expect(client.ready).toBe(false);

		FakeWebSocket.last.receive({ socket_id: 'abc' });
		expect(client.ready).toBe(true);
		expect(client.socketId).toBe('abc');
		expect(ready).toHaveBeenCalledOnce();
	});

	it('does not open a second socket while connecting', () => {
		const client = create();
		client.connect();
		client.connect();
		expect(FakeWebSocket.instances).toHaveLength(1);
	});

	it('sends the new token on an open socket', () => {
		const client = create();
		client.connect();
		FakeWebSocket.last.identify();
		client.setToken('token-new');
		expect(FakeWebSocket.last.sent.at(-1)).toEqual({ token: 'token-new' });
		expect(client.getToken()).toBe('token-new');
	});
});

describe('sending', () => {
	it('keeps messages until the socket is ready, subscriptions first', () => {
		const client = create();
		client.subscribe('private-orders.5');
		client.trigger('private-orders.5', 'client-note', { text: 'hi' }, 'protected');

		const ws = FakeWebSocket.last;
		ws.open();
		expect(ws.messages).toEqual([]);

		ws.receive({ socket_id: 's' });
		expect(ws.messages).toEqual([
			{ subscribe: 'private-orders.5' },
			{ channel: 'private-orders.5', event: 'client-note', message: { text: 'hi' }, type: 'protected' },
		]);
	});

	it('subscribes again after reconnecting', () => {
		const client = create({ reconnect: 3, reconnectDelay: 100 });
		client.subscribe('news');
		client.connect();
		FakeWebSocket.last.identify();

		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(100);
		expect(FakeWebSocket.instances).toHaveLength(2);
		FakeWebSocket.last.identify('socket-2');
		expect(FakeWebSocket.last.messages).toEqual([{ subscribe: 'news' }]);
	});

	it('warns about events for other clients without the client- prefix', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const client = create();
		client.trigger('news', 'Posted', { title: 'x' });
		expect(warn).toHaveBeenCalledOnce();

		warn.mockClear();
		client.trigger('news', 'Posted', { title: 'x' }, 'private');
		client.trigger('private-orders.5', 'client-note', { text: 'x' }, 'protected');
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('reconnecting', () => {
	it('tries again every reconnectDelay, up to reconnect times', () => {
		create({ reconnect: 2, reconnectDelay: 100 }).connect();
		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(100);
		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(100);
		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(1000);
		expect(FakeWebSocket.instances).toHaveLength(3);
	});

	it('counts the attempts again after a successful connection', () => {
		create({ reconnect: 1, reconnectDelay: 100 }).connect();
		for (let i = 0; i < 3; i++) {
			FakeWebSocket.last.identify();
			FakeWebSocket.last.drop();
			vi.advanceTimersByTime(100);
		}
		expect(FakeWebSocket.instances).toHaveLength(4);
	});

	it('does not reconnect after disconnect()', () => {
		const client = create({ reconnect: 5, reconnectDelay: 100 });
		const close = vi.fn();
		client.addListener('close', close);
		client.connect();
		FakeWebSocket.last.identify();

		client.disconnect();
		vi.advanceTimersByTime(1000);
		expect(FakeWebSocket.instances).toHaveLength(1);
		expect(close).toHaveBeenCalledOnce();
	});

	it('drops the queued messages on disconnect()', () => {
		const client = create();
		client.trigger('news', 'Posted', { title: 'x' }, 'private');
		client.disconnect();

		client.connect();
		FakeWebSocket.last.identify();
		expect(FakeWebSocket.last.messages).toEqual([]);
	});

	it('ignores the events of a socket replaced by a newer one', () => {
		const client = create({ reconnect: 5 });
		const close = vi.fn();
		client.connect();
		const old = FakeWebSocket.last;
		old.identify();
		client.disconnect();
		client.connect();
		client.addListener('close', close);
		FakeWebSocket.last.identify('socket-2');

		old.drop();
		old.receive({ socket_id: 'stale' });
		expect(close).not.toHaveBeenCalled();
		expect(client.socketId).toBe('socket-2');
		expect(client.ready).toBe(true);
	});
});

describe('listening', () => {
	it('hands the events of the channel to listen()', () => {
		const client = create();
		const shipped = vi.fn();
		client.subscribe('private-orders.5').listen('OrderShipped', shipped);
		client.connect();
		FakeWebSocket.last.identify();

		FakeWebSocket.last.receive({ channel: 'private-orders.5', event: 'OrderShipped', message: { id: 5 } });
		FakeWebSocket.last.receive({ channel: 'news', event: 'OrderShipped', message: { id: 6 } });
		expect(shipped).toHaveBeenCalledExactlyOnceWith({ id: 5 });
	});

	it('replays the last event to a listener with cache', () => {
		const client = create();
		const first = vi.fn();
		const listener = client.subscribe('news').listen('Posted', first, true);
		client.connect();
		FakeWebSocket.last.identify();
		FakeWebSocket.last.receive({ channel: 'news', event: 'Posted', message: { title: 'a' } });

		const late = vi.fn();
		listener.listen('Posted', late, true);
		expect(late).toHaveBeenCalledWith({ title: 'a' });
	});

	it('turns values with dataReviver', () => {
		const client = create({ dataReviver: { price: (value: number) => value * 100 } });
		const posted = vi.fn();
		client.subscribe('news').listen('Posted', posted);
		client.connect();
		FakeWebSocket.last.identify();
		FakeWebSocket.last.receive({ channel: 'news', event: 'Posted', message: { price: 2 } });
		expect(posted).toHaveBeenCalledWith({ price: 200 });
	});

	it('reports the errors of a channel to error()', () => {
		const client = create();
		const error = vi.fn();
		const other = vi.fn();
		client.subscribe('private-orders.5').error(error);
		client.subscribe('news').error(other);
		client.connect();
		FakeWebSocket.last.identify();

		FakeWebSocket.last.receive({ type: 'error', channel: 'private-orders.5', message: 'access revoked' });
		expect(error).toHaveBeenCalledWith({ channel: 'private-orders.5', message: 'access revoked' });
		expect(other).not.toHaveBeenCalled();
	});

	it('reports the errors of the socket to the error listeners', () => {
		const client = create();
		const error = vi.fn();
		client.addListener('error', error);
		client.connect();
		FakeWebSocket.last.open();
		FakeWebSocket.last.receive({ type: 'error', message: 'auth fail' });
		expect(error).toHaveBeenCalledWith({ type: 'error', message: 'auth fail' });
	});

	it('answers user() with the user the server knows', () => {
		const client = create();
		client.connect();
		FakeWebSocket.last.identify();
		const callback = vi.fn();
		client.user(callback);
		expect(FakeWebSocket.last.messages.at(-1)).toEqual({ me: true });

		FakeWebSocket.last.receive({ channel: '__SYSTEM', event: 'user', message: { id: 1, name: 'Ann' } });
		expect(callback).toHaveBeenCalledWith({ id: 1, name: 'Ann' });
	});
});

describe('unsubscribing', () => {
	it('keeps the channel while another listener uses it', () => {
		const client = create();
		const kept = vi.fn();
		const first = client.subscribe('news').listen('Posted', vi.fn());
		client.subscribe('news').listen('Posted', kept);
		client.connect();
		FakeWebSocket.last.identify();

		first.unsubscribe();
		expect(FakeWebSocket.last.messages).not.toContainEqual({ unsubscribe: 'news' });
		expect(client.countListeners('news')).toBe(1);

		FakeWebSocket.last.receive({ channel: 'news', event: 'Posted', message: { title: 'a' } });
		expect(kept).toHaveBeenCalledOnce();
	});

	it('leaves the channel with its last listener', () => {
		const client = create();
		const listener = client.subscribe('news');
		client.connect();
		FakeWebSocket.last.identify();

		listener.unsubscribe();
		expect(FakeWebSocket.last.messages.at(-1)).toEqual({ unsubscribe: 'news' });
		expect(client.countListeners('news')).toBe(-1);
	});

	it('unsubscribe(channel) removes every listener', () => {
		const client = create();
		const posted = vi.fn();
		client.subscribe('news').listen('Posted', posted);
		client.subscribe('news').listen('Posted', posted);
		client.connect();
		FakeWebSocket.last.identify();

		client.unsubscribe('news');
		FakeWebSocket.last.receive({ channel: 'news', event: 'Posted', message: { title: 'a' } });
		expect(posted).not.toHaveBeenCalled();
	});
});

describe('presence', () => {
	it('keeps here() up to date with joins and leaves', () => {
		const client = create();
		const here = vi.fn();
		client.subscribe('presence-room.1').here(here);
		client.connect();
		const ws = FakeWebSocket.last;
		ws.identify();

		ws.receive({ channel: 'presence-room.1', event: '__HERE', message: [{ id: 2, name: 'Bob' }] });
		ws.receive({ channel: 'presence-room.1', event: '__JOIN', message: { id: 3, name: 'Cid' } });
		ws.receive({ channel: 'presence-room.1', event: '__LEAVE', message: { id: 2, name: 'Bob' } });

		expect(here.mock.calls.map(([users]) => users.map((u: TUser) => u.id))).toEqual([[2], [2, 3], [3]]);
	});

	it('gives a late here() the current members, not the first list', () => {
		const client = create();
		const listener = client.subscribe('presence-room.1');
		client.connect();
		const ws = FakeWebSocket.last;
		ws.identify();
		ws.receive({ channel: 'presence-room.1', event: '__HERE', message: [{ id: 2, name: 'Bob' }] });
		ws.receive({ channel: 'presence-room.1', event: '__JOIN', message: { id: 3, name: 'Cid' } });

		const here = vi.fn();
		listener.here(here);
		expect(here).toHaveBeenCalledWith([{ id: 2, name: 'Bob' }, { id: 3, name: 'Cid' }]);
	});
});
