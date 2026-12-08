# Larasopp Client

WebSocket client for Laravel with full TypeScript support and type safety.

## Features

- 🔌 **WebSocket Connection** - Real-time bidirectional communication
- 🎯 **Full TypeScript Support** - Complete type safety for channels, events, and users
- 📡 **Channel Subscriptions** - Subscribe to multiple channels
- 🎧 **Event Listeners** - Listen to specific events with typed callbacks
- 👥 **Presence Channels** - Track users joining/leaving channels
- 🔐 **Authentication** - Token-based authentication
- 🔄 **Auto Reconnect** - Automatic reconnection with configurable delays
- ✅ **Type Safety** - Compile-time type checking for all operations

## Installation

```bash
npm install larasopp
# or
yarn add larasopp
# or
pnpm add larasopp
```

## Related Packages

- **Server**: [larasopp-server](https://www.npmjs.com/package/larasopp-server)
- **Laravel Package**: `composer require larasopp/larasopp`

## Quick Start

```typescript
import Larasopp from 'larasopp';

const larasopp = new Larasopp({
  host: 'ws://127.0.0.1:3001',
  token: 'your-auth-token'
});

larasopp.connect();
```

## TypeScript Support

Larasopp provides full TypeScript support with generic types for channels, events, and users.

### Defining Types

```typescript
// Define your channel events structure
type ChannelsEvents = {
  chat: {
    message: { text: string; author: string; timestamp: number };
    typing: { user: string };
    userJoined: { user: string };
  };
  notifications: {
    alert: { title: string; body: string; type: 'info' | 'warning' | 'error' };
    update: { version: string };
  };
};

// Define your user type
interface MyUser {
  id: number;
  name: string;
  email: string;
  avatar?: string;
}

// Create typed instance
const larasopp = new Larasopp<ChannelsEvents, MyUser>({
  host: 'ws://127.0.0.1:3001',
  token: 'your-token'
});
```

## API Reference

### Configuration

```typescript
interface IConfig {
  host: string;                    // WebSocket server URL
  token?: string;                  // Authentication token
  reviver?: (key: string, value: any) => any;  // JSON reviver function
  dataReviver?: { [key: string]: (value: any) => any };  // Per-key revivers
  reconnect?: number;              // Max reconnection attempts
  reconnectDelay?: number;         // Delay between reconnections (ms)
}
```

### Connection

#### `connect(token?: string)`

Connect to the WebSocket server.

```typescript
larasopp.connect();
// or with token
larasopp.connect('new-token');
```

#### `disconnect()`

Disconnect from the WebSocket server.

```typescript
larasopp.disconnect();
```

#### `setToken(token: string)`

Update authentication token.

```typescript
larasopp.setToken('new-token');
```

### Channels

#### Channel types

The type of a channel is part of its name, as in Laravel Echo:

| Name | Who can subscribe | Members list (`here`/`joining`/`leaving`) |
|------|-------------------|-------------------------------------------|
| `chat` | anyone with a valid token | no |
| `private-chat` | users allowed by `routes/channels.php` | no |
| `presence-chat` | users allowed by `routes/channels.php` | yes |

The server asks Laravel at the moment of subscribing (`/broadcasting/auth`), without the prefix:
`Broadcast::channel('chat', ...)` guards both `private-chat` and `presence-chat`. A refused subscription
is reported to [`error()`](#errorcallback-this). Laravel's `new PrivateChannel('chat')` is delivered to `private-chat`,
`new Channel('chat')` to `chat`: they are different channels.

#### `subscribe<K>(channel: K): Listener`

Subscribe to a channel. Returns a `Listener` instance for the channel.

```typescript
// TypeScript will enforce that 'chat' exists in ChannelsEvents
const listener = larasopp.subscribe('chat');
```

#### `unsubscribe<K>(channel: K, listener?: Listener)`

Unsubscribe from a channel. Without `listener` every listener of the channel is removed. With `listener` only that one is removed, and the channel is left when it was the last one.

```typescript
larasopp.unsubscribe('chat');
larasopp.unsubscribe('chat', listener);
```

#### `countListeners<K>(channel: K): number`

Get the number of listeners for a channel.

```typescript
const count = larasopp.countListeners('chat');
```

### Events

#### `listen<K>(event: K, callback, withCache?: boolean): this`

Listen to a specific event on the subscribed channel.

```typescript
const listener = larasopp.subscribe('chat');

// TypeScript knows 'message' exists and its data type
listener.listen('message', (data) => {
  // data is typed as { text: string; author: string; timestamp: number }
  console.log(data.text, data.author);
});

// withCache: true will call callback immediately if cached data exists
listener.listen('typing', (data) => {
  console.log(data.user, 'is typing');
}, true);
```

#### `trigger<K, E>(channel: K, event: E, message, permission?): void`

Trigger an event on a channel the socket is subscribed to.

**Events sent to other clients must start with `client-`** (`'public'` and `'protected'`), as Laravel Echo's whisper.
Other names belong to Laravel: the server drops them and reports it to `error()`, so a client cannot fake
an event of the backend. With `'private'` the event goes to Laravel only and any name is allowed
(names starting with `__` are reserved).

**Permission Levels:**

- **`'public'`** - Event will be sent to all channel subscribers AND to the API application
- **`'protected'`** - Event will be sent to all channel subscribers but NOT to the API application
- **`'private'`** - Event will be sent ONLY to the API application, not to channel subscribers

```typescript
// TypeScript ensures 'chat' channel and 'message' event exist
// and that the message matches the event type

// Public: sent to all subscribers and API
larasopp.trigger('chat', 'client-message', {
  text: 'Hello World',
  author: 'John Doe',
  timestamp: Date.now()
}, 'public');

// Protected: sent to the other subscribers only, not to API
larasopp.trigger('chat', 'client-typing', {
  user: 'Jane Doe'
}, 'protected');

// Private: sent to API only, any event name
larasopp.trigger('chat', 'App\\Events\\MessageRead', {
  message_id: 15
}, 'private');
```

### Event Permissions

When triggering events, you can specify one of three permission levels:

| Permission | Channel Subscribers | API Application | Event name | Use Case |
|------------|---------------------|-----------------|------------|----------|
| `'public'` | ✅ Yes, sender too | ✅ Yes | `client-…` | Broadcast to everyone including server-side processing |
| `'protected'` | ✅ Yes, others only | ❌ No | `client-…` | Client-to-client communication without server handling |
| `'private'` | ❌ No | ✅ Yes | any | Server-side only events (notifications, admin actions) |

**Examples:**

```typescript
// Public: Broadcast message to all users and process on server
larasopp.trigger('chat', 'client-message', {
  text: 'Hello everyone!',
  author: 'John'
}, 'public');

// Protected: Send to users but don't trigger server-side handlers
larasopp.trigger('chat', 'client-typing', {
  user: 'John'
}, 'protected');

// Private: Server-side only (e.g., admin notifications, system events)
larasopp.trigger('notifications', 'alert', {
  title: 'System Maintenance',
  body: 'Scheduled maintenance in 5 minutes'
}, 'private');
```

### Presence Channels

Members are sent on `presence-…` channels only. What the others see of a user is what the channel's callback in
`routes/channels.php` returns, so return only the fields they need:

```php
Broadcast::channel('room.{id}', fn ($user, $id) => $user->canJoinRoom($id)
    ? ['id' => $user->id, 'name' => $user->name]
    : false);
```

A user is one member however many sockets (tabs, devices) it has: `joining` fires with its first socket,
`leaving` with its last.

#### `here(callback, withCache?: boolean): this`

Get list of the other users currently in the channel.

```typescript
listener.here((users) => {
  // users is typed as MyUser[]
  users.forEach(user => {
    console.log(user.name, 'is here');
  });
});
```

#### `joining(callback, withCache?: boolean): this`

Listen for users joining the channel.

```typescript
listener.joining((user) => {
  // user is typed as MyUser
  console.log(user.name, 'joined');
});
```

#### `leaving(callback, withCache?: boolean): this`

Listen for users leaving the channel.

```typescript
listener.leaving((user) => {
  // user is typed as MyUser
  console.log(user.name, 'left');
});
```

### User Management

#### `user(callback): void`

Get current authenticated user.

```typescript
larasopp.user((user) => {
  // user is typed as MyUser
  console.log('Current user:', user.name);
});
```

#### `userRefresh(callback): void`

Refresh current user data.

```typescript
larasopp.userRefresh((user) => {
  // user is typed as MyUser
  console.log('Refreshed user:', user);
});
```

### Socket Events

#### `addListener(event, callback): EventListener | undefined`

Listen to socket-level events: `'open'`, `'close'`, `'error'`.

```typescript
larasopp.addListener('open', () => {
  console.log('Connected to WebSocket');
});

larasopp.addListener('close', () => {
  console.log('Disconnected from WebSocket');
});

larasopp.addListener('error', (error) => {
  console.error('WebSocket error:', error);
});
```

### Listener Management

#### `error(callback): this`

Errors of the channel: the subscription was denied, the access was revoked (the server checks it again
periodically and when the token changes) or an event sent to the channel was dropped.

```typescript
larasopp.subscribe('private-orders')
  .listen('App\\Events\\OrderShipped', (order) => {})
  .error(({ channel, message }) => {
    // message: 'subscription denied' | 'subscription failed, try again' | 'access revoked' | ...
  });
```

#### `remove()`

Remove all event listeners from a channel subscription.

```typescript
const listener = larasopp.subscribe('chat');
listener.listen('message', handleMessage);

// Later, remove all listeners
listener.remove();
```

#### `unsubscribe()`

Remove this listener's handlers. The channel is left only when no other listener of it remains.

```typescript
listener.unsubscribe();
```

## Complete Example

```typescript
import Larasopp from 'larasopp';

// Define types
type AppChannels = {
  'presence-chat': {
    'App\\Events\\MessageSent': { text: string; author: string };
    'client-typing': { user: string };
  };
  notifications: {
    alert: { title: string; body: string };
  };
};

interface AppUser {
  id: number;
  name: string;
  email: string;
}

// Create instance
const larasopp = new Larasopp<AppChannels, AppUser>({
  host: 'ws://127.0.0.1:3001',
  token: 'auth-token',
  reconnect: 5,
  reconnectDelay: 1000
});

// Connect
larasopp.connect();

// Listen to connection events
larasopp.addListener('open', () => {
  console.log('Connected');
});

// Subscribe to channel
const chatListener = larasopp.subscribe('presence-chat');

// Listen to events with full type safety
chatListener.listen('App\\Events\\MessageSent', (data) => {
  // TypeScript knows data structure
  console.log(`${data.author}: ${data.text}`);
});

chatListener.listen('client-typing', (data) => {
  console.log(`${data.user} is typing...`);
});

// Presence channel features
chatListener.here((users) => {
  console.log('Users in channel:', users.map(u => u.name));
});

chatListener.joining((user) => {
  console.log(`${user.name} joined`);
});

chatListener.leaving((user) => {
  console.log(`${user.name} left`);
});

chatListener.error(({ message }) => {
  console.warn('chat:', message);
});

// Tell the others
larasopp.trigger('presence-chat', 'client-typing', {
  user: 'John'
}, 'protected');

// Get current user
larasopp.user((user) => {
  console.log('Logged in as:', user.name);
});

// Cleanup
chatListener.unsubscribe();
larasopp.disconnect();
```

## Migrating from 1.x

All three packages share the version: the client 2.x works with larasopp-server 2.x and larasopp/larasopp 2.x. The protocol changed for security:

- **The token is sent in the first message**, not in the URL (URLs end up in proxy logs). Nothing to change in the
  app; a 2.x client cannot connect to an older server.
- **Private and presence channels are named with their prefix.** `subscribe('user-notifications-5')` becomes
  `subscribe('private-user-notifications-5')` when Laravel broadcasts to `new PrivateChannel('user-notifications-5')`.
  Before, a channel became private only once Laravel broadcast to it, and anyone could subscribe until then.
  Make the backend use one type per channel: the same name with `Channel` and `PrivateChannel` is now two channels.
- **`here`/`joining`/`leaving` work on `presence-…` channels only**, with the data the channel callback returns
  instead of the whole user model.
- **Events sent to other clients must start with `client-`.** An event named after a Laravel event and sent with
  `'public'` (e.g. `trigger('chat', 'App\\Events\\MessageRead', …)`) is dropped: send it with `'private'`
  and let Laravel broadcast it, or rename it `client-…`.
- **`waitSubscribe`** (5th argument of `trigger`) is ignored: messages are always sent after the socket's subscriptions.
- **Access is checked again** every few minutes and on `setToken()`: listen to `error()` for `'access revoked'`.

## Type Safety Benefits

With TypeScript support, you get:

- ✅ **Compile-time checks** - Catch errors before runtime
- ✅ **Autocomplete** - IDE suggests available channels and events
- ✅ **Type inference** - Automatic type detection for callbacks
- ✅ **Refactoring safety** - Rename channels/events with confidence
- ✅ **Documentation** - Types serve as inline documentation

## Testing

```bash
npm test
```

Unit tests with vitest and a fake `WebSocket` (`tests/FakeWebSocket.ts`): the token handshake, the queue until
`ready`, reconnecting, listeners, errors and presence.

## License

MIT

## Author

Sergey Serov

## Links

- [GitHub Repository](https://github.com/SergoMorello/larasopp.client)
- [NPM Package](https://www.npmjs.com/package/larasopp)
- [Server Package](https://www.npmjs.com/package/larasopp-server)
