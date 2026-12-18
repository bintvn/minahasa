import type { JSONValue } from './openapi-types.js';
import type { JSONSchema, StandardTypedV1 } from './schema.js';

type Extensions = { [key: `x-${string}`]: JSONValue };

export type AsyncapiReference = { $ref: string };
export type AsyncapiInfo = Extensions & {
  title: string;
  version: string;
  description?: string;
  termsOfService?: string;
  contact?: { name?: string; url?: string; email?: string };
  license?: { name: string; url?: string };
};
export type AsyncapiServer = Extensions & {
  host: string;
  protocol: string;
  pathname?: string;
  protocolVersion?: string;
  description?: string;
  title?: string;
  summary?: string;
  variables?: Record<string, JSONValue>;
  security?: readonly AsyncapiReference[];
};
export type AsyncapiParameter = Extensions & {
  description?: string;
  enum?: readonly string[];
  default?: string;
  examples?: readonly string[];
  location?: string;
};
export type AsyncapiAction = 'send' | 'receive';
export type AsyncapiMessage = Extensions & {
  name?: string;
  title?: string;
  summary?: string;
  description?: string;
  contentType?: string;
  examples?: readonly { name?: string; summary?: string; payload: JSONValue }[];
};
export type RealtimeAsyncapiMessage = AsyncapiMessage & {
  action: AsyncapiAction | readonly AsyncapiAction[];
} & (
    | { schema?: StandardTypedV1; payload?: JSONSchema }
    | {
        schema: Partial<Record<AsyncapiAction, StandardTypedV1>>;
        payload?: JSONSchema;
      }
  );
export type RealtimeAsyncapiChannel = Extensions & {
  channelId?: string;
  address?: string;
  title?: string;
  summary?: string;
  description?: string;
  parameters?: Record<string, AsyncapiParameter>;
  bindings?: Record<string, JSONValue>;
  messages?: Record<string, RealtimeAsyncapiMessage>;
  security?: readonly AsyncapiReference[];
};
export type RealtimeAsyncapi = RealtimeAsyncapiChannel & {
  protocol?: string;
  serverIds?: readonly string[];
  channels?: readonly RealtimeAsyncapiChannel[];
  /** Transport metadata emitted only when undocumented mounts are included. */
  undocumented?: true;
};
export type AsyncapiMountDescriptor = {
  readonly name: string;
  readonly pattern: string;
  readonly upgrade?: boolean;
  readonly asyncapi?: false | RealtimeAsyncapi;
};
export type AsyncapiOptions = Extensions & {
  info?: Partial<AsyncapiInfo>;
  servers?: Record<string, AsyncapiServer>;
  includeUndocumented?: boolean;
  defaultContentType?: string;
  components?: { securitySchemes?: Record<string, Record<string, JSONValue> | AsyncapiReference> };
};
export type AsyncapiHttpOptions = AsyncapiOptions & { endpoint?: string; enabled?: boolean };
export type AsyncapiChannel = Omit<
  RealtimeAsyncapiChannel,
  'channelId' | 'messages' | 'security'
> & {
  address: string;
  servers?: readonly AsyncapiReference[];
  messages?: Record<
    string,
    AsyncapiMessage & { payload?: { schemaFormat: string; schema: JSONSchema } }
  >;
};
export type AsyncapiOperation = {
  action: AsyncapiAction;
  channel: AsyncapiReference;
  messages: readonly AsyncapiReference[];
  security?: readonly AsyncapiReference[];
};
export type AsyncapiDocument = Omit<AsyncapiOptions, 'info' | 'includeUndocumented'> & {
  asyncapi: '3.1.0';
  info: AsyncapiInfo;
  channels: Record<string, AsyncapiChannel>;
  operations: Record<string, AsyncapiOperation>;
};
