import type { NativeReviver, ReviverLike, ReviverRules } from "data-reviver";
import type Listener from "./Listener";
import {
	SocketEvents,
	ListenerEvents
} from "./constants";

export type TSocketEvents = typeof SocketEvents[number];

export type TListenerEvents = typeof ListenerEvents[number];

export type TListenerCallback = (data:{channel: string}) => void;

/** Who receives an event sent with trigger(): see the README. */
export type TPermissions = 'public' | 'protected' | 'private';

/**
 * Who may subscribe to a channel, given apart from its name: anyone ("public"), the users Laravel allows ("private"),
 * the same with a members list ("presence"). The same name with two access modifiers is two channels.
 */
export type TChannelAccess = 'public' | 'private' | 'presence';

export type TMessage<T> = {
	subscribe?: string;
	unsubscribe?: string;
	channel?: string;
	access?: TChannelAccess;
	event?: string;
	token?: string;
	message?: T;
	permission?: TPermissions;
	me?: true | 'refresh';
};

/** data-reviver rules: a key without `& = ! < >` is a field rule, a key with them is an object rule. */
export type TConfigDataReviver = ReviverRules;

export interface IConfig {
	host: string;
	token?: string;
	/** A JSON.parse reviver function, or a Reviver instance from data-reviver. */
	reviver?: NativeReviver | ReviverLike;
	dataReviver?: TConfigDataReviver;
	/** Apply the object rules of dataReviver at any depth, not only to the message root. */
	reviverDepth?: boolean;
	/** Reuse the built reviver until reviver, dataReviver or reviverDepth change. Default: true. */
	reviverCache?: boolean;
	reconnect?: number;
	reconnectDelay?: number;
	debug?: boolean;
};

export type TUser = {
	id: string | number;
	[key: string]: unknown;
};

export type TChannelEntry<TUserType extends TUser = TUser> = {
	name: string;
	access: TChannelAccess;
	listeners: Listener<any, TUserType>[];
};

export type TJoinData<T extends TUser = TUser> = T;

export type TLeaveData<T extends TUser = TUser> = T;

export type THereCallback<T extends TUser = TUser> = (users: T[]) => void;

export type TListenCallback<T = unknown> = (data: T) => void;

/** The server refused the subscription, revoked the access or dropped an event sent to the channel. */
export type TChannelError = {
	channel: string;
	access: TChannelAccess;
	message: string;
};

export type TErrorCallback = (error: TChannelError) => void;

export type TJoiningCallback<T extends TUser = TUser> = (data: TJoinData<T>) => void;

export type TLeavingCallback<T extends TUser = TUser> = (data: TLeaveData<T>) => void;