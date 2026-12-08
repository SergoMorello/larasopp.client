import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Larasopp, { Reviver } from "../src";
import { Reviver as PackageReviver } from "data-reviver";
import { FakeWebSocket } from "./FakeWebSocket";

type TChannels = {
	news: { Posted: { title: string } };
	'orders.5': { OrderShipped: { id: number }; 'client-note': { text: string } };
	'room.1': { 'client-typing': { user: string } };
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
		client.subscribe('orders.5', 'private');
		client.trigger('orders.5', 'client-note', { text: 'hi' }, 'protected', 'private');

		const ws = FakeWebSocket.last;
		ws.open();
		expect(ws.messages).toEqual([]);

		ws.receive({ socket_id: 's' });
		expect(ws.messages).toEqual([
			{ subscribe: 'orders.5', access: 'private' },
			{ channel: 'orders.5', access: 'private', event: 'client-note', message: { text: 'hi' }, permission: 'protected' },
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
		expect(FakeWebSocket.last.messages).toEqual([{ subscribe: 'news', access: 'public' }]);
	});

	it('warns about events for other clients without the client- prefix', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const client = create();
		client.trigger('news', 'Posted', { title: 'x' });
		expect(warn).toHaveBeenCalledOnce();

		warn.mockClear();
		client.trigger('news', 'Posted', { title: 'x' }, 'private');
		client.trigger('orders.5', 'client-note', { text: 'x' }, 'protected', 'private');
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

	it('emits reconnect once the socket is ready again after losing the connection', () => {
		const client = create({ reconnect: 3, reconnectDelay: 100 });
		const reconnect = vi.fn();
		client.addListener('reconnect', reconnect);
		client.connect();
		FakeWebSocket.last.identify();
		expect(reconnect).not.toHaveBeenCalled();

		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(100);
		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(100);
		expect(reconnect).not.toHaveBeenCalled();

		FakeWebSocket.last.identify('socket-2');
		expect(reconnect).toHaveBeenCalledOnce();
		expect(FakeWebSocket.last.messages).toEqual([]);
	});

	it('emits reconnect after the channels are subscribed again', () => {
		const client = create({ reconnect: 3, reconnectDelay: 100 });
		client.subscribe('news');
		client.connect();
		FakeWebSocket.last.identify();
		FakeWebSocket.last.drop();
		vi.advanceTimersByTime(100);

		const sent: unknown[] = [];
		client.addListener('reconnect', () => sent.push(...FakeWebSocket.last.messages));
		FakeWebSocket.last.identify('socket-2');
		expect(sent).toEqual([{ subscribe: 'news', access: 'public' }]);
	});

	it('does not emit reconnect for a new token or after disconnect()', () => {
		const client = create({ reconnect: 3, reconnectDelay: 100 });
		const reconnect = vi.fn();
		client.addListener('reconnect', reconnect);
		client.connect();
		FakeWebSocket.last.identify();
		client.setToken('token-new');
		FakeWebSocket.last.receive({ socket_id: 'socket-1' });

		client.disconnect();
		client.connect();
		FakeWebSocket.last.identify('socket-2');
		expect(reconnect).not.toHaveBeenCalled();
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
		client.subscribe('orders.5', 'private').listen('OrderShipped', shipped);
		client.connect();
		FakeWebSocket.last.identify();

		FakeWebSocket.last.receive({ channel: 'orders.5', access: 'private', event: 'OrderShipped', message: { id: 5 } });
		FakeWebSocket.last.receive({ channel: 'orders.5', access: 'public', event: 'OrderShipped', message: { id: 6 } });
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'OrderShipped', message: { id: 7 } });
		expect(shipped).toHaveBeenCalledExactlyOnceWith({ id: 5 });
	});

	it('replays the last event to a listener with cache', () => {
		const client = create();
		const first = vi.fn();
		const listener = client.subscribe('news').listen('Posted', first, true);
		client.connect();
		FakeWebSocket.last.identify();
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message: { title: 'a' } });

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
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message: { price: 2 } });
		expect(posted).toHaveBeenCalledWith({ price: 200 });
	});

	it('reports the errors of a channel to error()', () => {
		const client = create();
		const error = vi.fn();
		const other = vi.fn();
		client.subscribe('orders.5', 'private').error(error);
		client.subscribe('orders.5').error(other);
		client.connect();
		FakeWebSocket.last.identify();

		FakeWebSocket.last.receive({ type: 'error', channel: 'orders.5', access: 'private', message: 'access revoked' });
		expect(error).toHaveBeenCalledWith({ channel: 'orders.5', access: 'private', message: 'access revoked' });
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
		expect(FakeWebSocket.last.messages).not.toContainEqual({ unsubscribe: 'news', access: 'public' });
		expect(client.countListeners('news')).toBe(1);

		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message: { title: 'a' } });
		expect(kept).toHaveBeenCalledOnce();
	});

	it('leaves the channel with its last listener', () => {
		const client = create();
		const listener = client.subscribe('news');
		client.connect();
		FakeWebSocket.last.identify();

		listener.unsubscribe();
		expect(FakeWebSocket.last.messages.at(-1)).toEqual({ unsubscribe: 'news', access: 'public' });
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
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message: { title: 'a' } });
		expect(posted).not.toHaveBeenCalled();
	});
});

describe('channels of the same name', () => {
	it('subscribes to a public and a private channel of the same name apart, and leaves them apart', () => {
		const client = create();
		const pub = vi.fn();
		const priv = vi.fn();
		client.subscribe('orders.5').listen('OrderShipped', pub);
		const privateListener = client.subscribe('orders.5', 'private').listen('OrderShipped', priv);
		client.connect();
		const ws = FakeWebSocket.last;
		ws.identify();
		expect(ws.messages).toEqual([
			{ subscribe: 'orders.5', access: 'public' },
			{ subscribe: 'orders.5', access: 'private' },
		]);

		ws.receive({ channel: 'orders.5', access: 'private', event: 'OrderShipped', message: { id: 5 } });
		expect(priv).toHaveBeenCalledOnce();
		expect(pub).not.toHaveBeenCalled();

		privateListener.unsubscribe();
		expect(ws.messages.at(-1)).toEqual({ unsubscribe: 'orders.5', access: 'private' });
		expect(client.countListeners('orders.5', 'private')).toBe(-1);
		expect(client.countListeners('orders.5')).toBe(1);
	});
});

describe('presence', () => {
	it('keeps here() up to date with joins and leaves', () => {
		const client = create();
		const here = vi.fn();
		client.subscribe('room.1', 'presence').here(here);
		client.connect();
		const ws = FakeWebSocket.last;
		ws.identify();

		ws.receive({ channel: 'room.1', access: 'presence', event: '__HERE', message: [{ id: 2, name: 'Bob' }] });
		ws.receive({ channel: 'room.1', access: 'presence', event: '__JOIN', message: { id: 3, name: 'Cid' } });
		ws.receive({ channel: 'room.1', access: 'presence', event: '__LEAVE', message: { id: 2, name: 'Bob' } });

		expect(here.mock.calls.map(([users]) => users.map((u: TUser) => u.id))).toEqual([[2], [2, 3], [3]]);
	});

	it('gives a late here() the current members, not the first list', () => {
		const client = create();
		const listener = client.subscribe('room.1', 'presence');
		client.connect();
		const ws = FakeWebSocket.last;
		ws.identify();
		ws.receive({ channel: 'room.1', access: 'presence', event: '__HERE', message: [{ id: 2, name: 'Bob' }] });
		ws.receive({ channel: 'room.1', access: 'presence', event: '__JOIN', message: { id: 3, name: 'Cid' } });

		const here = vi.fn();
		listener.here(here);
		expect(here).toHaveBeenCalledWith([{ id: 2, name: 'Bob' }, { id: 3, name: 'Cid' }]);
	});
});

describe('data-reviver', () => {
	const receivePosted = (client: ReturnType<typeof create>, message: unknown) => {
		const posted = vi.fn();
		client.subscribe('news').listen('Posted', posted);
		client.connect();
		FakeWebSocket.last.identify();
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message });
		return posted;
	};

	it('re-exports Reviver and createReviver from data-reviver', async () => {
		const { createReviver } = await import('../src');
		expect(Reviver).toBe(PackageReviver);
		expect(createReviver()).toBeInstanceOf(PackageReviver);
	});

	it('applies object rules from dataReviver with reviverDepth', () => {
		const client = create({
			dataReviver: { 'id&route': (obj: any) => ({ ...obj, revived: true }) },
			reviverDepth: true
		});
		const posted = receivePosted(client, { images: [{ id: 1, route: '/a' }] });
		expect(posted).toHaveBeenCalledWith({ images: [{ id: 1, route: '/a', revived: true }] });
	});

	it('does not reach nested objects without reviverDepth', () => {
		const client = create({ dataReviver: { 'id&route': (obj: any) => ({ ...obj, revived: true }) } });
		const posted = receivePosted(client, { images: [{ id: 1, route: '/a' }] });
		expect(posted).toHaveBeenCalledWith({ images: [{ id: 1, route: '/a' }] });
	});

	it('does not turn createdAt and updatedAt into Dates on its own', () => {
		const client = create({ dataReviver: { price: (value: number) => value * 100 } });
		const posted = receivePosted(client, { createdAt: '2024-01-01', updatedAt: 0, price: 1 });
		expect(posted).toHaveBeenCalledWith({ createdAt: '2024-01-01', updatedAt: 0, price: 100 });
	});

	it('turns createdAt into a Date only with an explicit rule', () => {
		const client = create({ dataReviver: { createdAt: (value: string) => new Date(value) } });
		const posted = receivePosted(client, { createdAt: '2024-01-01T00:00:00.000Z' });
		expect(posted).toHaveBeenCalledWith({ createdAt: new Date('2024-01-01T00:00:00.000Z') });
	});

	it('uses a Reviver instance in reviver as is', () => {
		const client = create({
			reviver: new Reviver({ fields: { price: (value: number) => value * 100 }, skipNull: true }),
			dataReviver: { price: () => 'ignored' }
		});
		const posted = receivePosted(client, { price: 2, createdAt: 'x' });
		expect(posted).toHaveBeenCalledWith({ price: 200, createdAt: 'x' });
	});

	it('keeps a reviver function as a plain JSON.parse reviver that disables dataReviver', () => {
		const client = create({
			reviver: (key, value) => (key === 'price' ? value * 10 : value),
			dataReviver: { price: () => 'ignored' }
		});
		const posted = receivePosted(client, { price: 2 });
		expect(posted).toHaveBeenCalledWith({ price: 20 });
	});

	it('builds the reviver once for all messages while the cache is on', () => {
		const spy = vi.spyOn(PackageReviver.prototype, 'parse');
		const client = create({ dataReviver: { price: (value: number) => value * 100 } });
		receivePosted(client, { price: 1 });
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message: { price: 2 } });

		expect(spy.mock.instances.length).toBeGreaterThan(2);
		expect(new Set(spy.mock.instances).size).toBe(1);
	});

	it('picks up rules added to the same dataReviver object with reviverCache: false', () => {
		const dataReviver: Record<string, (value: any) => any> = {};
		const client = create({ dataReviver, reviverCache: false });
		const posted = receivePosted(client, { price: 1 });

		dataReviver.price = value => value * 100;
		FakeWebSocket.last.receive({ channel: 'news', access: 'public', event: 'Posted', message: { price: 2 } });

		expect(posted).toHaveBeenNthCalledWith(1, { price: 1 });
		expect(posted).toHaveBeenNthCalledWith(2, { price: 200 });
	});
});

