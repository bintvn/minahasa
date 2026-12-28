import type { OutgoingHttpHeader, OutgoingHttpHeaders, OutgoingMessageEventMap } from 'node:http';
import type { OpenapiOperation } from './openapi-types.js';
import type { InferInput, InferOutput, StandardSchemaV1 } from './schema.js';
import type {
  HttpMethod,
  JSONResponseStatus,
  MinahasaRequest,
  MinahasaResponse,
  NextFunction,
  RequestHandler,
  RequestShape,
  SSEResponse,
} from './types.js';

export type RequestSchemaLocation = 'params' | 'query' | 'headers' | 'cookies' | 'body';

export type ResponseMediaType = 'application/json' | 'text/event-stream';

export type RouteResponseContentSchema = Readonly<
  Partial<Record<ResponseMediaType, StandardSchemaV1>>
>;
export type RouteResponseSchema = StandardSchemaV1 | RouteResponseContentSchema;

type RouteResponses = Readonly<Partial<Record<JSONResponseStatus, RouteResponseSchema>>>;
type KeysOf<Value> = Value extends unknown ? keyof Value : never;

export type RouteSchema = Partial<Record<RequestSchemaLocation, StandardSchemaV1>> & {
  bodyRequired?: boolean;
  responses?: RouteResponses;
};

export type ValidatedRequest<
  S extends RouteSchema,
  Shape extends RequestShape<Shape> = {},
> = MinahasaRequest<Shape> & {
  readonly validated: {
    readonly [K in keyof S as K extends RequestSchemaLocation ? K : never]: InferOutput<
      Extract<S[K], StandardSchemaV1>
    >;
  };
};

type ResponseEntry<Responses, Status extends number> = Status extends keyof Responses
  ? Responses[Status]
  : `${Status}` extends keyof Responses
    ? Responses[`${Status}`]
    : never;

type EntrySchema<Entry, Media extends ResponseMediaType> = Entry extends StandardSchemaV1
  ? Media extends 'application/json'
    ? Entry
    : never
  : Media extends keyof Entry
    ? Extract<Entry[Media], StandardSchemaV1>
    : never;

type StatusMediaInput<Responses, Status extends number, Media extends ResponseMediaType> = [
  EntrySchema<ResponseEntry<Responses, Status>, Media>,
] extends [never]
  ? unknown
  : InferInput<EntrySchema<ResponseEntry<Responses, Status>, Media>>;

type StatusMediaInputs<
  Responses,
  Status extends number,
  Media extends ResponseMediaType,
> = Responses extends unknown
  ? Status extends number
    ? (input: StatusMediaInput<Responses, Status, Media>) => void
    : never
  : never;

type ResponseInput<
  S extends RouteSchema,
  Status extends number,
  Media extends ResponseMediaType = 'application/json',
> = number extends Status
  ? unknown
  : StatusMediaInputs<NonNullable<S['responses']>, Status, Media> extends (
        input: infer Input,
      ) => void
    ? Input
    : never;

type ResponseSend<Input> = unknown extends Input
  ? Parameters<MinahasaResponse['send']>[0]
  : Extract<Input, object> | string | Buffer;

type FluentResponseMethod = {
  [Key in keyof MinahasaResponse]-?: MinahasaResponse[Key] extends (
    ...args: never[]
  ) => MinahasaResponse
    ? Key
    : never;
}[keyof MinahasaResponse];

export interface ValidatedResponse<S extends RouteSchema, Status extends number = 200> extends Omit<
  MinahasaResponse,
  FluentResponseMethod | 'statusCode' | 'json' | 'send' | 'sse'
> {
  readonly statusCode: Status;
  status<Code extends number>(code: Code): ValidatedResponse<S, Code>;
  json(data: ResponseInput<S, Status, 'application/json'>): void | Promise<void>;
  send(body: ResponseSend<ResponseInput<S, Status, 'application/json'>>): void | Promise<void>;
  sse(): SSEResponse<ResponseInput<S, Status, 'text/event-stream'>>;

  setHeader(...args: Parameters<MinahasaResponse['setHeader']>): this;
  appendHeader(...args: Parameters<MinahasaResponse['appendHeader']>): this;
  setHeaders(...args: Parameters<MinahasaResponse['setHeaders']>): this;
  setTimeout(...args: Parameters<MinahasaResponse['setTimeout']>): this;
  setDefaultEncoding(encoding: BufferEncoding): this;
  destroy(error?: Error): this;
  end(callback?: () => void): this;
  end(chunk: any, callback?: () => void): this;
  end(chunk: any, encoding: BufferEncoding, callback?: () => void): this;
  writeHead(
    statusCode: number,
    statusMessage?: string,
    headers?: OutgoingHttpHeaders | OutgoingHttpHeader[],
  ): this;
  writeHead(statusCode: number, headers?: OutgoingHttpHeaders | OutgoingHttpHeader[]): this;

  addListener<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  addListener(eventName: string | symbol, listener: (...args: any[]) => void): this;
  off<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  off(eventName: string | symbol, listener: (...args: any[]) => void): this;
  on<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  on(eventName: string | symbol, listener: (...args: any[]) => void): this;
  once<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  once(eventName: string | symbol, listener: (...args: any[]) => void): this;
  prependListener<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  prependListener(eventName: string | symbol, listener: (...args: any[]) => void): this;
  prependOnceListener<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  prependOnceListener(eventName: string | symbol, listener: (...args: any[]) => void): this;
  removeListener<Event extends keyof OutgoingMessageEventMap>(
    eventName: Event,
    listener: (...args: OutgoingMessageEventMap[Event]) => void,
  ): this;
  removeListener(eventName: string | symbol, listener: (...args: any[]) => void): this;
  removeAllListeners<Event extends keyof OutgoingMessageEventMap>(eventName?: Event): this;
  removeAllListeners(eventName?: string | symbol): this;
  setMaxListeners(count: number): this;
}

export type RouteHandler<S extends RouteSchema, Shape extends RequestShape<Shape> = {}> = (
  request: ValidatedRequest<S, Shape>,
  response: KeysOf<NonNullable<S['responses']>> extends never
    ? MinahasaResponse
    : ValidatedResponse<S>,
  next: NextFunction,
) => unknown;

type RouteMetadata = {
  /** Override the application body limit for this endpoint. */
  maxBodyBytes?: number;
  openapi?: boolean | OpenapiOperation;
  middleware?: readonly RequestHandler[];
};

export type SchemalessRouteOptions<Shape extends RequestShape<Shape> = {}> = RouteMetadata & {
  schema?: never;
  handler: RouteHandler<{}, Shape>;
};

export type SchemaRouteOptions<
  S extends RouteSchema,
  Shape extends RequestShape<Shape> = {},
  AllowedStatus extends string = JSONResponseStatus,
> = RouteMetadata & {
  schema: S &
    Record<Exclude<KeysOf<S>, keyof RouteSchema>, never> &
    Partial<Record<Exclude<keyof RouteSchema, KeysOf<S>>, never>> & {
      responses?: Record<
        Exclude<KeysOf<NonNullable<S['responses']>>, AllowedStatus | NumericKey<AllowedStatus>>,
        never
      >;
    };
  handler: RouteHandler<NoInfer<S>, Shape>;
};

type MethodMetadata<Method extends string> = Method extends 'TRACE'
  ? { openapi?: boolean | (Omit<OpenapiOperation, 'requestBody'> & { requestBody?: never }) }
  : unknown;

export type MethodSchemaRouteOptions<
  Method extends string,
  S extends RouteSchema,
  Shape extends RequestShape<Shape> = {},
> = SchemaRouteOptions<S, Shape, Method extends 'HEAD' ? never : JSONResponseStatus> &
  MethodMetadata<Method> &
  (Method extends 'TRACE' ? { schema: { body?: never; bodyRequired?: never } } : unknown);

export type MethodSchemalessRouteOptions<
  Method extends string,
  Shape extends RequestShape<Shape> = {},
> = SchemalessRouteOptions<Shape> & MethodMetadata<Method>;

type NumericKey<Key extends string> = Key extends `${infer Code extends number}` ? Code : never;

export type RouteOptions<S extends RouteSchema = never, Shape extends RequestShape<Shape> = {}> = [
  S,
] extends [never]
  ? SchemalessRouteOptions<Shape>
  : SchemaRouteOptions<S, Shape>;

export type RegisteredRouteOptions = RouteMetadata & {
  schema?: RouteSchema;
  handler: (...args: never[]) => unknown;
};

export function defineRoute<const S extends RouteSchema, Shape extends RequestShape<Shape> = {}>(
  options: SchemaRouteOptions<S, Shape>,
): SchemaRouteOptions<S, Shape>;
export function defineRoute<Shape extends RequestShape<Shape> = {}>(
  options: SchemalessRouteOptions<Shape>,
): SchemalessRouteOptions<Shape>;
export function defineRoute(options: RegisteredRouteOptions): RegisteredRouteOptions {
  return options;
}

export type RouteDescriptor = {
  readonly method: HttpMethod | 'USE';
  readonly pattern: string;
  readonly prefix?: string;
  readonly schema?: RouteSchema;
  readonly openapi?: boolean | OpenapiOperation;
};
