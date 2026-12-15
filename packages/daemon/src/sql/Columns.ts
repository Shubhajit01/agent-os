import { Option, Predicate, Schema, SchemaGetter } from "effect"

/**
 * Schema helpers that map a domain model to a SQLite row and back, so a table's columns are
 * derived from the model's fields and no Layer writes a mapper by hand. Pure `effect/Schema`.
 */

/** An optional domain field stored in a nullable column: absent <-> `NULL`. */
export const nullable = <S extends Schema.Top>(schema: S) =>
  Schema.NullOr(Schema.toEncoded(schema)).pipe(
    Schema.decodeTo(Schema.optionalKey(schema), {
      decode: SchemaGetter.transformOptional((o) => Option.filter(o, Predicate.isNotNull)),
      encode: SchemaGetter.transformOptional((o) => Option.orElseSome(o, () => null)),
    }),
  )

/** A field stored as JSON text. */
export const json = Schema.fromJsonString

/** The SQL column of a domain field: `requirementId` -> `requirement_id`. */
export const column = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** A struct whose encoded keys are the SQL columns of its fields. */
export const row = <const F extends Schema.Struct.Fields>(fields: F) =>
  Schema.Struct(fields).pipe(
    Schema.encodeKeys(
      Object.fromEntries(Object.keys(fields).map((k) => [k, column(k)])) as {
        readonly [K in keyof F]?: string
      },
    ),
  )

/**
 * The key column of a table that holds one row (this device's identity, its forge, ...).
 * `CHECK (singleton = 1)` in the DDL keeps it to one row.
 */
export const singleton = { singleton: Schema.Literal(1) }
