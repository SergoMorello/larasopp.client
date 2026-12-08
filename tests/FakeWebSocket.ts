type THandler = ((event: any) => void) | null;

/** Stands in for the browser's WebSocket: the tests open it, feed it messages and read what was sent. */
export class FakeWebSocket {
	public static instances: FakeWebSocket[] = [];
	public static readonly CONNECTING = 0;
	public static readonly OPEN = 1;
	public static readonly CLOSING = 2;
	public static readonly CLOSED = 3;
	public readonly CONNECTING = 0;
	public readonly OPEN = 1;
	public readonly CLOSING = 2;
	public readonly CLOSED = 3;

	public readyState = 0;
	public sent: any[] = [];
	public onopen: THandler = null;
	public onclose: THandler = null;
	public onerror: THandler = null;
	public onmessage: THandler = null;

	constructor(public readonly url: string) {
		FakeWebSocket.instances.push(this);
	}

	public static get last() {
		return FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
	}

	public static reset() {
		FakeWebSocket.instances = [];
	}

	public send(data: string) {
		if (this.readyState !== 1) throw new Error('not open');
		this.sent.push(JSON.parse(data));
	}

	public close() {
		if (this.readyState === 3) return;
		this.readyState = 3;
		this.onclose?.({ type: 'close', code: 1000, reason: '', wasClean: true });
	}

	// What the server does

	public open() {
		this.readyState = 1;
		this.onopen?.({ type: 'open' });
	}

	public receive(message: unknown) {
		this.onmessage?.({ data: JSON.stringify(message) });
	}

	/** Opens the socket and answers the token as the server does. */
	public identify(socketId = 'socket-1') {
		this.open();
		this.receive({ socket_id: socketId });
	}

	public drop() {
		this.readyState = 3;
		this.onclose?.({ type: 'close', code: 1006, reason: '', wasClean: false });
	}

	/** Messages sent after the token. */
	public get messages() {
		return this.sent.filter((message) => !('token' in message));
	}
}
