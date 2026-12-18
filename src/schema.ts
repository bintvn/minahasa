export interface StandardTypedV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardTypedV1.Props<Input, Output>;
}

export declare namespace StandardTypedV1 {
  export interface Props<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: Types<Input, Output> | undefined;
  }

  export interface Types<Input = unknown, Output = Input> {
    readonly input: Input;
    readonly output: Output;
  }

  export type InferInput<S extends StandardTypedV1> = NonNullable<S['~standard']['types']>['input'];
  export type InferOutput<S extends StandardTypedV1> = NonNullable<
    S['~standard']['types']
  >['output'];
}

export type InferInput<S extends StandardTypedV1> = StandardTypedV1.InferInput<S>;
export type InferOutput<S extends StandardTypedV1> = StandardTypedV1.InferOutput<S>;

export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardSchemaV1.Props<Input, Output>;
}

export declare namespace StandardSchemaV1 {
  export interface Props<Input = unknown, Output = Input> extends StandardTypedV1.Props<
    Input,
    Output
  > {
    readonly validate: (
      value: unknown,
      options?: Options,
    ) => Result<Output> | Promise<Result<Output>>;
  }

  export interface Options {
    readonly libraryOptions?: Record<string, unknown> | undefined;
  }

  export type Result<Output> = SuccessResult<Output> | FailureResult;
  export interface SuccessResult<Output> {
    readonly value: Output;
    readonly issues?: undefined;
  }
  export interface FailureResult {
    readonly issues: readonly Issue[];
  }
  export interface Issue {
    readonly message: string;
    readonly path?: readonly (PropertyKey | PathSegment)[] | undefined;
  }
  export interface PathSegment {
    readonly key: PropertyKey;
  }
  export type Types<Input = unknown, Output = Input> = StandardTypedV1.Types<Input, Output>;
  export type InferInput<S extends StandardTypedV1> = StandardTypedV1.InferInput<S>;
  export type InferOutput<S extends StandardTypedV1> = StandardTypedV1.InferOutput<S>;
}

export interface StandardJSONSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardJSONSchemaV1.Props<Input, Output>;
}

export declare namespace StandardJSONSchemaV1 {
  export interface Props<Input = unknown, Output = Input> extends StandardTypedV1.Props<
    Input,
    Output
  > {
    readonly jsonSchema: Converter;
  }
  export interface Converter {
    readonly input: (options: Options) => Record<string, unknown>;
    readonly output: (options: Options) => Record<string, unknown>;
  }
  export type Target = 'draft-2020-12' | 'draft-07' | 'openapi-3.0' | (string & {});
  export interface Options {
    readonly target: Target;
    readonly libraryOptions?: Record<string, unknown> | undefined;
  }
  export type Types<Input = unknown, Output = Input> = StandardTypedV1.Types<Input, Output>;
  export type InferInput<S extends StandardTypedV1> = StandardTypedV1.InferInput<S>;
  export type InferOutput<S extends StandardTypedV1> = StandardTypedV1.InferOutput<S>;
}

export type SchemaDirection = 'input' | 'output';
export type JSONSchema = boolean | Record<string, unknown>;

function standardOf(value: unknown) {
  const standard = (value as Partial<StandardTypedV1> | null | undefined)?.['~standard'];
  return standard?.version === 1
    ? (standard as typeof standard &
        Partial<StandardSchemaV1.Props> &
        Partial<StandardJSONSchemaV1.Props>)
    : undefined;
}

export class Schema {
  public static canValidate(value: unknown): value is StandardSchemaV1 {
    return typeof standardOf(value)?.validate === 'function';
  }

  public static canConvert(value: unknown): value is StandardJSONSchemaV1;
  public static canConvert(value: unknown, io: SchemaDirection): boolean;
  public static canConvert(value: unknown, io?: SchemaDirection): boolean {
    const converter = standardOf(value)?.jsonSchema;
    return io
      ? typeof converter?.[io] === 'function'
      : typeof converter?.input === 'function' && typeof converter?.output === 'function';
  }

  public static async validate<S extends StandardSchemaV1>(
    schema: S,
    value: unknown,
  ): Promise<StandardSchemaV1.Result<InferOutput<S>>> {
    const standard = standardOf(schema);
    if (typeof standard?.validate !== 'function') {
      throw new TypeError('Expected a Standard Schema v1 validator.');
    }
    return (await standard.validate(value)) as StandardSchemaV1.Result<InferOutput<S>>;
  }

  public static toJSONSchema(
    schema: StandardTypedV1,
    io: SchemaDirection,
    target: StandardJSONSchemaV1.Target = 'draft-2020-12',
  ): JSONSchema {
    const converter = standardOf(schema)?.jsonSchema;
    if (typeof converter?.[io] !== 'function') {
      throw new TypeError(`Expected a Standard JSON Schema v1 ${io} converter.`);
    }
    return converter[io]({ target });
  }
}
