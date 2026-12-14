import type { JSONSchema } from './schema.js';
import type { HttpStatus } from './types.js';

export type JSONValue =
  null | boolean | number | string | readonly JSONValue[] | { readonly [key: string]: JSONValue };

type Extensions = { [key: `x-${string}`]: JSONValue };

export type OpenapiReference = {
  $ref: string;
  summary?: string;
  description?: string;
};
export type OpenapiSecurity = Record<string, readonly string[]>;
export type OpenapiServer = Extensions & {
  url: string;
  name?: string;
  description?: string;
  variables?: Record<string, { default: string; enum?: readonly string[]; description?: string }>;
};
export type OpenapiTag = Extensions & {
  name: string;
  summary?: string;
  parent?: string;
  kind?: string;
  description?: string;
  externalDocs?: OpenapiExternalDocs;
};
export type OpenapiExternalDocs = Extensions & { url: string; description?: string };
export type OpenapiInfo = Extensions & {
  title: string;
  version: string;
  summary?: string;
  description?: string;
  termsOfService?: string;
  contact?: Extensions & { name?: string; url?: string; email?: string };
  license?: Extensions & { name: string; identifier?: string; url?: string };
};
export type OpenapiExample = Extensions & {
  summary?: string;
  description?: string;
  value?: JSONValue;
  dataValue?: JSONValue;
  serializedValue?: string;
  externalValue?: string;
};
export type OpenapiEncoding = Extensions & {
  contentType?: string;
  headers?: Record<string, Record<string, unknown> | OpenapiReference>;
  style?: string;
  explode?: boolean;
  allowReserved?: boolean;
  encoding?: Record<string, OpenapiEncoding>;
  prefixEncoding?: readonly OpenapiEncoding[];
  itemEncoding?: OpenapiEncoding;
};
export type OpenapiMediaType = Extensions & {
  schema?: JSONSchema;
  itemSchema?: JSONSchema;
  example?: JSONValue;
  examples?: Record<string, OpenapiExample | OpenapiReference>;
  encoding?: Record<string, OpenapiEncoding>;
  prefixEncoding?: readonly OpenapiEncoding[];
  itemEncoding?: OpenapiEncoding;
};
export type OpenapiContent = Record<string, OpenapiMediaType | OpenapiReference>;
export type OpenapiParameter = Extensions & {
  name: string;
  description?: string;
  deprecated?: boolean;
  example?: JSONValue;
  examples?: Record<string, OpenapiExample | OpenapiReference>;
} & (
    | ((
        { in: 'path'; required?: true } | { in: 'query' | 'header' | 'cookie'; required?: boolean }
      ) & {
        allowEmptyValue?: boolean;
        style?: string;
        explode?: boolean;
        allowReserved?: boolean;
      } & ({ schema?: JSONSchema; content?: never } | { schema?: never; content: OpenapiContent }))
    | {
        in: 'querystring';
        required?: boolean;
        content: OpenapiContent;
        schema?: never;
        style?: never;
        explode?: never;
        allowReserved?: never;
        allowEmptyValue?: never;
      }
  );
export type OpenapiRequestBody = Extensions & {
  description?: string;
  required?: boolean;
  content?: OpenapiContent;
};
export type OpenapiResponse = Extensions & {
  summary?: string;
  description?: string;
  headers?: Record<string, Record<string, unknown> | OpenapiReference>;
  content?: OpenapiContent;
  links?: Record<string, Record<string, unknown> | OpenapiReference>;
};
export type OpenapiResponses = Extensions &
  Partial<
    Record<HttpStatus | `${1 | 2 | 3 | 4 | 5}XX` | 'default', OpenapiResponse | OpenapiReference>
  >;
export type OpenapiOperation = Extensions & {
  tags?: readonly string[];
  summary?: string;
  description?: string;
  externalDocs?: OpenapiExternalDocs;
  operationId?: string;
  parameters?: readonly (OpenapiParameter | OpenapiReference)[];
  requestBody?: OpenapiRequestBody | OpenapiReference;
  responses?: OpenapiResponses;
  callbacks?: Record<string, Record<string, unknown> | OpenapiReference>;
  deprecated?: boolean;
  security?: readonly OpenapiSecurity[];
  servers?: readonly OpenapiServer[];
};
export type OpenapiPathItem = Extensions &
  Partial<
    Record<
      'get' | 'post' | 'put' | 'patch' | 'delete' | 'options' | 'head' | 'trace' | 'query',
      OpenapiOperation
    >
  > & {
    $ref?: string;
    summary?: string;
    description?: string;
    servers?: readonly OpenapiServer[];
    parameters?: readonly (OpenapiParameter | OpenapiReference)[];
    additionalOperations?: Record<string, OpenapiOperation>;
  };

export type OpenapiComponents = Extensions & {
  mediaTypes?: OpenapiContent;
  schemas?: Record<string, JSONSchema>;
  parameters?: Record<string, OpenapiParameter | OpenapiReference>;
  responses?: Record<string, OpenapiResponse | OpenapiReference>;
  requestBodies?: Record<string, OpenapiRequestBody | OpenapiReference>;
  examples?: Record<string, OpenapiExample | OpenapiReference>;
  securitySchemes?: Record<string, Record<string, unknown> | OpenapiReference>;
  headers?: Record<string, Record<string, unknown> | OpenapiReference>;
  links?: Record<string, Record<string, unknown> | OpenapiReference>;
  callbacks?: Record<string, Record<string, unknown> | OpenapiReference>;
  pathItems?: Record<string, OpenapiPathItem | OpenapiReference>;
};

type OpenapiMetadata = Extensions & {
  $self?: string;
  servers?: readonly OpenapiServer[];
  tags?: readonly OpenapiTag[];
  webhooks?: Record<string, OpenapiPathItem>;
  components?: OpenapiComponents;
  security?: readonly OpenapiSecurity[];
  externalDocs?: OpenapiExternalDocs;
  jsonSchemaDialect?: string;
};

export type OpenapiDocument = OpenapiMetadata & {
  openapi: '3.2.1';
  info: OpenapiInfo;
  paths: Record<string, OpenapiPathItem>;
};

export type OpenapiOptions = OpenapiMetadata & {
  info?: Partial<OpenapiInfo>;
  includeUndocumented?: boolean;
};

export type OpenapiHttpOptions = OpenapiOptions & {
  enabled?: boolean;
  endpoint?: string;
};
