import {
	type EventListener
} from "easy-event-emitter";
import Core from "./Core";
import { SocketEvents, CLIENT_EVENT_PREFIX } from "./constants";
import Listener from "./Listener";
import type {
	IConfig,
	TPermissions,
	TSocketEvents,
	TListenerCallback,
	TChannels,
	TUser
} from "./types";

class Larasopp<TChannelsEvents = Record<string, Record<string, unknown>>, TUserType extends TUser = TUser> extends Core {
	private readonly channels: TChannels<TChannelsEvents, TUserType>;

	constructor(config: IConfig) {
		super(config);
		
		this.channels = {} as TChannels<TChannelsEvents, TUserType>;

		this.listenResumeSubscribes();
	}

	private listenResumeSubscribes() {
		this.addListener('ready', () => {
			(Object.keys(this.channels) as Array<keyof TChannelsEvents>).forEach((channel) => this.send({
				subscribe: channel as string
			}));
		});
	}

	public user(callback: (user: TUserType) => void) {
		if (!this.status) return;
		this.events.once(`__SYSTEM:user`, callback);
		this.send({me: true});
	}

	public userRefresh(callback: (user: TUserType) => void) {
		if (!this.status) return;
		this.events.once(`__SYSTEM:user-refresh`, callback);
		this.send({me: 'refresh'});
	}

	public subscribe<K extends keyof TChannelsEvents>(channel: K): Listener<TChannelsEvents[K], TUserType> {
		const listener = new Listener<TChannelsEvents[K], TUserType>(channel as string, this as any);
		this.pushListener(channel, listener);
		return listener;
	}

	/**
	 * Leaves the channel. With a listener only that one is removed, and the channel is left
	 * when it was the last: other parts of the app may still listen to it.
	 */
	public unsubscribe<K extends keyof TChannelsEvents>(channel: K, listener?: Listener<TChannelsEvents[K], TUserType>) {
		const listeners = this.channels[channel];
		if (!listeners) return;
		if (listener) {
			const index = listeners.indexOf(listener);
			if (index === -1) return;
			listeners.splice(index, 1);
			listener.remove();
			if (listeners.length) return;
		}else{
			listeners.forEach((item) => item.remove());
		}
		delete this.channels[channel];
		// A socket that is not ready yet has no subscriptions: the channel is just not subscribed again.
		if (this.ready) {
			this.send({
				unsubscribe: channel as string
			});
		}
	}

	public trigger<K extends keyof TChannelsEvents, E extends keyof TChannelsEvents[K]>(
		channel: K,
		event: E,
		message: TChannelsEvents[K][E],
		permission?: TPermissions,
		waitSubscribe?: boolean
	): void;
	public trigger(
		channel: string,
		event: string,
		message: unknown,
		permission?: TPermissions,
		waitSubscribe?: boolean
	): void;
	public trigger(
		channel: string,
		event: string,
		message: unknown,
		permission: TPermissions = 'public',
		/** @deprecated Messages are always sent after the subscriptions of the socket: no need to wait. */
		waitSubscribe: boolean = false
	): void {
		if (permission !== 'private' && !event.startsWith(CLIENT_EVENT_PREFIX)) {
			console.warn(`Larasopp: events sent to other clients must start with "${CLIENT_EVENT_PREFIX}", the server drops "${event}"`);
		}
		this.send({
			channel: channel,
			event: event,
			message: message,
			type: permission
		});
	}

	private pushListener<K extends keyof TChannelsEvents>(channel: K, listener: Listener<TChannelsEvents[K], TUserType>): void {
		if (!this.channels[channel]) {
			this.channels[channel] = [];
			// Not ready yet: every channel is subscribed on "ready".
			if (this.ready) {
				this.send({
					subscribe: channel as string
				});
			}else{
				this.ensureConnected();
			}
		}
		this.channels[channel]!.push(listener);
	}

	public countListeners<K extends keyof TChannelsEvents>(channel: K): number {
		if (!this.channels[channel]) return -1;
		return this.channels[channel]!.length;
	}

	public addListener(event: TSocketEvents, callback: TListenerCallback): EventListener | undefined {
		if (!SocketEvents.includes(event)) return;
		return this.events.addListener(event, callback);
	}
}

export type {
	Listener,
	EventListener
};

export type {
	IConfig,
	TChannelError,
	TPermissions,
	TUser
} from "./types";

export default Larasopp;