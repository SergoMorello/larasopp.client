import {
	type EventListener
} from "easy-event-emitter";
import Core from "./Core";
import { SocketEvents, CLIENT_EVENT_PREFIX, channelKey } from "./constants";
import Listener from "./Listener";
import type {
	IConfig,
	TPermissions,
	TChannelAccess,
	TSocketEvents,
	TListenerCallback,
	TChannelEntry,
	TUser
} from "./types";

class Larasopp<TChannelsEvents = Record<string, Record<string, unknown>>, TUserType extends TUser = TUser> extends Core {
	/** The subscribed channels by channelKey(): the same name with another access modifier is another channel. */
	private readonly channels = new Map<string, TChannelEntry<TUserType>>();

	constructor(config: IConfig) {
		super(config);

		this.listenResumeSubscribes();
	}

	private listenResumeSubscribes() {
		this.addListener('ready', () => {
			this.channels.forEach(({ name, access }) => this.send({
				subscribe: name,
				access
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

	/**
	 * Subscribes to a channel. Its access modifier is given apart from its name: "public" (default),
	 * "private" or "presence", as Laravel's Channel, PrivateChannel and PresenceChannel.
	 */
	public subscribe<K extends keyof TChannelsEvents>(channel: K, access: TChannelAccess = 'public'): Listener<TChannelsEvents[K], TUserType> {
		const listener = new Listener<TChannelsEvents[K], TUserType>(channel as string, access, this as any);
		this.pushListener(channel as string, access, listener);
		return listener;
	}

	/**
	 * Leaves the channel. With a listener only that one is removed, and the channel is left
	 * when it was the last: other parts of the app may still listen to it.
	 */
	public unsubscribe<K extends keyof TChannelsEvents>(channel: K, access: TChannelAccess = 'public', listener?: Listener<TChannelsEvents[K], TUserType>) {
		const key = channelKey(channel as string, access);
		const entry = this.channels.get(key);
		if (!entry) return;
		const listeners = entry.listeners;
		if (listener) {
			const index = listeners.indexOf(listener);
			if (index === -1) return;
			listeners.splice(index, 1);
			listener.remove();
			if (listeners.length) return;
		}else{
			listeners.forEach((item) => item.remove());
		}
		this.channels.delete(key);
		// A socket that is not ready yet has no subscriptions: the channel is just not subscribed again.
		if (this.ready) {
			this.send({
				unsubscribe: channel as string,
				access
			});
		}
	}

	/**
	 * Sends an event to a channel the socket is subscribed to.
	 * @param permission who receives it: see the README
	 * @param access the access modifier of the channel, "public" by default
	 */
	public trigger<K extends keyof TChannelsEvents, E extends keyof TChannelsEvents[K]>(
		channel: K,
		event: E,
		message: TChannelsEvents[K][E],
		permission?: TPermissions,
		access?: TChannelAccess
	): void;
	public trigger(
		channel: string,
		event: string,
		message: unknown,
		permission?: TPermissions,
		access?: TChannelAccess
	): void;
	public trigger(
		channel: string,
		event: string,
		message: unknown,
		permission: TPermissions = 'public',
		access: TChannelAccess = 'public'
	): void {
		if (permission !== 'private' && !event.startsWith(CLIENT_EVENT_PREFIX)) {
			console.warn(`Larasopp: events sent to other clients must start with "${CLIENT_EVENT_PREFIX}", the server drops "${event}"`);
		}
		this.send({
			channel,
			access,
			event,
			message,
			permission
		});
	}

	private pushListener(name: string, access: TChannelAccess, listener: Listener<any, TUserType>): void {
		const key = channelKey(name, access);
		let entry = this.channels.get(key);
		if (!entry) {
			entry = { name, access, listeners: [] };
			this.channels.set(key, entry);
			// Not ready yet: every channel is subscribed on "ready".
			if (this.ready) {
				this.send({
					subscribe: name,
					access
				});
			}else{
				this.ensureConnected();
			}
		}
		entry.listeners.push(listener);
	}

	public countListeners<K extends keyof TChannelsEvents>(channel: K, access: TChannelAccess = 'public'): number {
		const entry = this.channels.get(channelKey(channel as string, access));
		if (!entry) return -1;
		return entry.listeners.length;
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

export {
	Reviver,
	createReviver
} from "data-reviver";

export type {
	ReviverOptions,
	ReviverRules,
	ReviverLike,
	ObjectRule
} from "data-reviver";

export type {
	IConfig,
	TChannelAccess,
	TChannelError,
	TPermissions,
	TUser
} from "./types";

export default Larasopp;