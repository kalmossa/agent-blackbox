import protobuf from 'protobufjs/light.js';
import { z } from 'zod';

const MAX_DEPTH = 8;
const NO_PARENT = /^0*$/;

const field = (type: string, id: number, rule?: 'repeated') => ({ type, id, ...(rule && { rule }) });

/** Les seuls champs lus, avec les numéros du format officiel OTLP. Les autres sont ignorés au décodage. */
const Request = protobuf.Root.fromJSON({
  nested: {
    Request: { fields: { resourceSpans: field('ResourceSpans', 1, 'repeated') } },
    ResourceSpans: { fields: { resource: field('Resource', 1), scopeSpans: field('ScopeSpans', 2, 'repeated') } },
    Resource: { fields: { attributes: field('KeyValue', 1, 'repeated') } },
    ScopeSpans: { fields: { spans: field('Span', 2, 'repeated') } },
    Span: {
      fields: {
        traceId: field('bytes', 1),
        spanId: field('bytes', 2),
        parentSpanId: field('bytes', 4),
        name: field('string', 5),
        startTimeUnixNano: field('fixed64', 7),
        endTimeUnixNano: field('fixed64', 8),
        attributes: field('KeyValue', 9, 'repeated'),
        events: field('Event', 11, 'repeated'),
        status: field('Status', 15),
      },
    },
    Event: { fields: { name: field('string', 2), attributes: field('KeyValue', 3, 'repeated') } },
    Status: { fields: { message: field('string', 2), code: field('int32', 3) } },
    KeyValue: { fields: { key: field('string', 1), value: field('AnyValue', 2) } },
    AnyValue: {
      oneofs: { value: { oneof: ['stringValue', 'boolValue', 'intValue', 'doubleValue', 'arrayValue', 'kvlistValue'] } },
      fields: {
        stringValue: field('string', 1),
        boolValue: field('bool', 2),
        intValue: field('int64', 3),
        doubleValue: field('double', 4),
        arrayValue: field('ArrayValue', 5),
        kvlistValue: field('KeyValueList', 6),
      },
    },
    ArrayValue: { fields: { values: field('AnyValue', 1, 'repeated') } },
    KeyValueList: { fields: { values: field('KeyValue', 1, 'repeated') } },
  },
}).lookupType('Request');

const nano = z.union([z.string().regex(/^\d{1,19}$/), z.number().int().nonnegative()]).transform(BigInt);
const attributes = z
  .array(z.object({ key: z.string(), value: z.unknown() }))
  .default([])
  .transform((list) => Object.fromEntries(list.map(({ key, value }) => [key, plain(value)])));

const requestSchema = z.object({
  resourceSpans: z
    .array(
      z.object({
        resource: z.object({ attributes }).optional(),
        scopeSpans: z
          .array(
            z.object({
              spans: z
                .array(
                  z.object({
                    traceId: z.string().regex(/^[0-9a-f]{32}$/i),
                    spanId: z.string().regex(/^[0-9a-f]{16}$/i),
                    parentSpanId: z.string().default(''),
                    name: z.string().default(''),
                    startTimeUnixNano: nano,
                    endTimeUnixNano: nano,
                    attributes,
                    events: z.array(z.object({ name: z.string().default(''), attributes })).default([]),
                    status: z.object({ code: z.union([z.number(), z.string()]).default(0), message: z.string().default('') }).optional(),
                  }),
                )
                .default([]),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

export type Attributes = Record<string, unknown>;
export type Span = {
  traceId: string;
  spanId: string;
  isRoot: boolean;
  name: string;
  start: bigint;
  end: bigint;
  attributes: Attributes;
  service: string;
  /** Message d'erreur, ou null si l'opération a réussi. */
  error: string | null;
};

/** `{ stringValue: "x" }` devient `"x"`. */
function plain(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) return null;
  const v = value as Record<string, unknown>;
  if ('stringValue' in v) return v.stringValue;
  if ('boolValue' in v) return v.boolValue;
  if ('intValue' in v || 'doubleValue' in v) return Number(v.intValue ?? v.doubleValue);
  if ('arrayValue' in v) return listOf(v.arrayValue).map((item) => plain(item, depth + 1));
  if ('kvlistValue' in v) {
    const pairs = listOf(v.kvlistValue) as { key?: unknown; value?: unknown }[];
    return Object.fromEntries(pairs.map((pair) => [String(pair?.key), plain(pair?.value, depth + 1)]));
  }
  return null;
}
const listOf = (value: unknown): unknown[] => {
  const values = (value as { values?: unknown } | null)?.values;
  return Array.isArray(values) ? values : [];
};

/** Remet le binaire dans la forme de la version JSON du format, où les identifiants sont en hexadécimal. */
function fromBinary(body: Uint8Array): unknown {
  const request = Request.toObject(Request.decode(body), { longs: String });
  for (const { scopeSpans = [] } of request.resourceSpans ?? []) {
    for (const { spans = [] } of scopeSpans) {
      for (const span of spans) {
        for (const id of ['traceId', 'spanId', 'parentSpanId']) {
          if (span[id]) span[id] = Buffer.from(span[id]).toString('hex');
        }
      }
    }
  }
  return request;
}

/** Lit un envoi OpenTelemetry, binaire (le format par défaut des SDK) ou JSON. Lève une erreur s'il est illisible. */
export function decodeSpans(body: unknown): Span[] {
  const request = requestSchema.parse(body instanceof Uint8Array ? fromBinary(body) : body);
  return request.resourceSpans.flatMap(({ resource, scopeSpans }) =>
    scopeSpans.flatMap(({ spans }) =>
      spans.map((s) => {
        const failed = s.status?.code === 2 || s.status?.code === 'STATUS_CODE_ERROR';
        const thrown = s.events.find((e) => e.name === 'exception')?.attributes['exception.message'];
        return {
          traceId: s.traceId.toLowerCase(),
          spanId: s.spanId.toLowerCase(),
          isRoot: NO_PARENT.test(s.parentSpanId),
          name: s.name,
          start: s.startTimeUnixNano,
          end: s.endTimeUnixNano,
          attributes: s.attributes,
          service: String(resource?.attributes['service.name'] ?? ''),
          error: failed ? s.status!.message || String(thrown ?? 'Erreur sans message') : null,
        };
      }),
    ),
  );
}
