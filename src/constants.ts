export const SocketEvents = ['open', 'close', 'error', 'ready', 'reconnect'] as const;

export const ListenerEvents = ['subscribe', 'unsubscribe'] as const;

/** Events clients send to each other must start with it: other names come from Laravel only. */
export const CLIENT_EVENT_PREFIX = 'client-';

/** Identifies a channel in the client: its access modifier and its name. */
export const channelKey = (channel: string, access: string) => `${access}:${channel}`;
