import EventEmitter from "easy-event-emitter";
import { ListenerEvents, channelKey } from "./constants";
import { resolveReviver } from "./resolveReviver";
import type {
	IConfig,
	TListenerEvents,
	TMessage
} from "./types";

abstract class Core {
	public readonly events: EventEmitter;
	private ws?: WebSocket;
	private _socketId?: string;
	private _ready: boolean;
	/** The connection of a ready socket was lost: on the next "ready" events may have been missed. */
	private lost: boolean;
	private config: IConfig;
	private reconnectCount: number;
	private reconnectTimer?: ReturnType<typeof setTimeout>;
	/** Messages sent before the server identified the socket: it ignores them until then. */
	private queue: TMessage<unknown>[];

	constructor(config: IConfig) {
		this.events = new EventEmitter;
		this.reconnectCount = 0;
		this._ready = false;
		this.lost = false;
		this.queue = [];
		this.config = config;

		this.handleOpen = this.handleOpen.bind(this);
		this.handleClose = this.handleClose.bind(this);
		this.handleError = this.handleError.bind(this);
		this.handleMessage = this.handleMessage.bind(this);
		this.tryReconnect = this.tryReconnect.bind(this);
	}

	public setConfig(config: IConfig) {
		this.config = config;
		return this;
	}

	public getConfig() {
		return this.config;
	}

	/**
	 * Sets the token. On an open socket the server identifies the user again;
	 * if it is another user the socket gets a new "ready" and the channels are subscribed again.
	 */
	public setToken(token: string) {
		this.config = {
			...this.config,
			token
		};
		if (this.ws && this.ws.readyState === this.ws.OPEN) {
			this.send({
				token
			});
		}
		return this;
	}

	public getToken() {
		return this.config.token;
	}

	/**
	 * Connect to websocket
	 * @returns {this}
	 */
	public connect(token?: string): this {
		if (token) this.config = { ...this.config, token };
		if (this.ws && (this.ws.readyState === this.ws.OPEN || this.ws.readyState === this.ws.CONNECTING)) return this;
		if (this.config.debug) {
			console.log('ws_connect');
		}
		if (!this.config.token) {
			console.warn('Larasopp: no token, call connect(token) or setToken() first');
			return this;
		}
		try {
			// The token is sent in the first message, not in the URL: URLs end up in proxy logs.
			const ws = new WebSocket(this.config.host);
			this.ws = ws;
			// A socket replaced by a newer one must not touch the state of the current connection.
			const current = () => this.ws === ws || this.ws === undefined;
			ws.onopen = (e) => current() && this.handleOpen(e);
			ws.onclose = (e) => current() && this.handleClose(e);
			ws.onerror = (e) => current() && this.handleError(e);
			ws.onmessage = (e) => this.ws === ws && this.handleMessage(e);
		}catch(e) {
			console.warn(e);
			// Event and CloseEvent constructors are missing in React Native.
			this.handleError({ type: 'error', message: String(e) } as unknown as Event);
			this.handleClose({ type: 'close', code: 1006, reason: String(e), wasClean: false } as unknown as CloseEvent);
		}

		return this;
	}

	/**
	 * Disconnect
	 * @returns {void}
	 */
	public disconnect(): void {
		if (this.config.debug) {
			console.log('ws_disconnect');
		}
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		this.reconnectTimer = undefined;
		this.reconnectCount = 0;
		this.queue = [];
		this._ready = false;
		this.lost = false;
		const ws = this.ws;
		// Cleared first: the close event must not start a reconnect.
		this.ws = undefined;
		if (ws && ws.readyState !== ws.CLOSED && ws.readyState !== ws.CLOSING) {
			ws.close();
		}
	}

	protected isJson(str: string) {
		try {
			JSON.parse(str);
		} catch (e) {
			return false;
		}
		return true;
	}

	private tryReconnect() {
		if (this.config.debug) {
			console.log('ws_try_reconnect', this.reconnectTimer);
		}
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = undefined;
			if (
				typeof this.config.reconnect === 'undefined' ||
				this.reconnectCount >= this.config.reconnect ||
				typeof this.ws === 'undefined' ||
				this.status ||
				this.ws.readyState === this.ws.CONNECTING
			) return;
			++this.reconnectCount;
			this.connect();
		}, this.config.reconnectDelay ?? 1000);
	}

	private handleOpen(e: Event): void {
		if (this.config.debug) {
			console.log('ws_open', e);
		}
		this.ws?.send(JSON.stringify({ token: this.config.token }));
		this.events.emit("open", e);
	}

	private handleClose(e: CloseEvent): void {
		if (this.config.debug) {
			console.log('ws_close', e);
		}
		if (this._ready) this.lost = true;
		this._ready = false;
		this.events.emit("close", e);
		this.tryReconnect();
	}

	private handleError(e: Event): void {
		if (this.config.debug) {
			console.log('ws_error', e);
		}
		this.events.emit("error", e);
	}

	private jsonParse(str: string) {
		return resolveReviver(this.config).parse(str);
	}

	private handleMessage(e: MessageEvent): void {
		if (this.config.debug) {
			console.log('ws_message', e.data);
		}
		let json: any;
		try {
			json = this.jsonParse(e.data);
		}catch(err) {
			return;
		}
		if (!json || typeof json !== 'object') return;

		if (json.socket_id) {
			this._socketId = json.socket_id;
			this._ready = true;
			this.reconnectCount = 0;
			const reconnected = this.lost;
			this.lost = false;
			this.events.emit('ready', true);
			this.flushQueue();
			// After "ready": the channels are subscribed again, so what the listeners reload stays current.
			if (reconnected) this.events.emit('reconnect', true);
			return;
		}
		// Channel messages carry their access modifier; those of the server itself (__SYSTEM) do not.
		const key = json.access ? channelKey(json.channel, json.access) : json.channel;
		if (json.type === 'error') {
			if (this.config.debug) {
				console.warn('ws_server_error', json.access, json.channel, json.message);
			}
			if (json.channel) {
				this.events.emit(`${key}:__ERROR`, { channel: json.channel, access: json.access, message: json.message });
			}else{
				this.events.emit('error', { type: 'error', message: json.message } as unknown as Event);
			}
			return;
		}
		this.emitListener(json.event, key, json.channel);
		this.events.emit(`${key}:${json.event}`, json.message);
	}

	private emitListener(method: TListenerEvents, key: string, channel: string): void {
		if (ListenerEvents.includes(method)) {
			this.events.emit(`${method}:${key}`, {
				channel
			});
		}
	}

	public get socketId() {
		return this._socketId;
	}

	public get status(): boolean {
		if (!this.ws) return false;
		return this.ws.readyState === this.ws.OPEN;
	}

	/** The socket is open and the server identified its user. */
	public get ready(): boolean {
		return this.status && this._ready;
	}

	private _send<T>(message: TMessage<T>) {
		if (!this.ws || !this.status) return;
		this.ws.send(JSON.stringify(message));
	}

	private flushQueue() {
		const queue = this.queue;
		this.queue = [];
		queue.forEach((message) => this._send(message));
	}

	/** Opens the socket if there is none, as sending a message always did. */
	protected ensureConnected() {
		if (!this.ws || this.ws.readyState === this.ws.CLOSED || this.ws.readyState === this.ws.CLOSING) this.connect();
	}

	protected send<T>(message: TMessage<T>) {
		if (this.ready) {
			this._send(message);
			return;
		}
		this.queue.push(message);
		this.ensureConnected();
	}
}

export default Core;
