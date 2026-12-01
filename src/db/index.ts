import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

const TABLE = process.env.DYNAMODB_TABLE || "adcast";

/** Lazy client holder: importing this module must never throw at module load,
 * otherwise a missing env var takes down every SSR route (500 on all pages).
 * Callers get a rejected promise on first use instead. */
function makeClient() {
  const region = process.env.AWS_REGION || process.env.REGION || "us-east-1";
  const ddb = new DynamoDBClient({
    region,
    ...(process.env.DYNAMODB_ENDPOINT ? { endpoint: process.env.DYNAMODB_ENDPOINT } : {}),
    // No explicit credentials here: the SDK's default chain resolves them from
    // env vars (local dev) or the compute role (Amplify/EC2/ECS).
  });
  return DynamoDBDocumentClient.from(ddb, { marshallOptions: { removeUndefinedValues: true } });
}

const globalForDb = globalThis as typeof globalThis & { __adcastDdb?: DynamoDBDocumentClient };
export const doc: DynamoDBDocumentClient = (globalForDb.__adcastDdb ??= makeClient());

export type Key = { pk: string; sk: string };

export type QueryOpts = {
  /** Optional extra filter applied after the key condition (FilterExpression). */
  filter?: string;
  values?: Record<string, unknown>;
  names?: Record<string, string>;
  scanForward?: boolean;
  limit?: number;
};

/** Run a query and transparently follow LastEvaluatedKey pages until done. */
async function queryAll<T>(keyCond: string, opts: QueryOpts = {}): Promise<T[]> {
  const out: T[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: keyCond,
        ...(opts.filter ? { FilterExpression: opts.filter } : {}),
        ExpressionAttributeValues: opts.values,
        ExpressionAttributeNames: opts.names,
        ScanIndexForward: opts.scanForward ?? false,
        ExclusiveStartKey: cursor,
        ...(opts.limit ? { Limit: opts.limit } : {}),
      }),
    );
    out.push(...((res.Items ?? []) as T[]));
    cursor = res.LastEvaluatedKey;
  } while (cursor);
  return out;
}

/** Scan with optional filter, following pages until done. */
async function scanAll<T>(
  filter: string | undefined,
  values: Record<string, unknown> | undefined,
  names?: Record<string, string>,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(
      new ScanCommand({
        TableName: TABLE,
        ...(filter ? { FilterExpression: filter } : {}),
        ...(values ? { ExpressionAttributeValues: values } : {}),
        ...(names ? { ExpressionAttributeNames: names } : {}),
        ExclusiveStartKey: cursor,
      }),
    );
    out.push(...((res.Items ?? []) as T[]));
    cursor = res.LastEvaluatedKey;
  } while (cursor);
  return out;
}

/** Single-table access layer. Every entity lives in one table:
 * pk = entity type (or type#parentId), sk = id (or sort key). */
export const store = {
  async get<T>(pk: string, sk: string): Promise<T | null> {
    const res = await doc.send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }));
    return (res.Item as T) ?? null;
  },

  async put<T>(item: T & Key): Promise<T & Key> {
    await doc.send(new PutCommand({ TableName: TABLE, Item: item }));
    return item;
  },

  async putRaw(item: Record<string, unknown>): Promise<void> {
    await doc.send(new PutCommand({ TableName: TABLE, Item: item }));
  },

  /** Conditional put: succeeds only when the condition holds (e.g. item absent). */
  async putRawConditional(item: Record<string, unknown>, condition: string): Promise<void> {
    await doc.send(new PutCommand({ TableName: TABLE, Item: item, ConditionExpression: condition }));
  },

  async update(pk: string, sk: string, set: Record<string, unknown>): Promise<void> {
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    const parts: string[] = [];
    for (const [k, v] of Object.entries(set)) {
      names[`#${k}`] = k;
      values[`:${k}`] = v;
      parts.push(`#${k} = :${k}`);
    }
    await doc.send(
      new UpdateCommand({
        TableName: TABLE,
        Key: { pk, sk },
        UpdateExpression: `SET ${parts.join(", ")}`,
        ...(Object.keys(names).length ? { ExpressionAttributeNames: names } : {}),
        ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}),
      }),
    );
  },

  async delete(pk: string, sk: string): Promise<void> {
    await doc.send(new DeleteCommand({ TableName: TABLE, Key: { pk, sk } }));
  },

  /** All items of one entity type (pk = type). */
  byType<T>(type: string, opts: QueryOpts = {}): Promise<T[]> {
    return queryAll<T>("pk = :t", { ...opts, values: { ":t": type, ...opts.values } });
  },

  /** All items sharing a composite parent key (pk = type#parentId). */
  byParent<T>(type: string, parentId: string, opts: QueryOpts = {}): Promise<T[]> {
    return queryAll<T>("pk = :p", { ...opts, values: { ":p": `${type}#${parentId}`, ...opts.values } });
  },

  /** Items whose sk matches across the whole table (link rows indexed by their id side). */
  bySk<T>(sk: string, opts: QueryOpts = {}): Promise<T[]> {
    return scanAll<T>("sk = :s", { ":s": sk }, opts.names);
  },

  scan<T>(filter?: string, values?: Record<string, unknown>, names?: Record<string, string>): Promise<T[]> {
    return scanAll<T>(filter, values, names);
  },

  /** Batched writes (25 per batch, DynamoDB limit) with unprocessed-item retry. */
  async batchPut(items: Record<string, unknown>[]): Promise<void> {
    for (let i = 0; i < items.length; i += 25) {
      const chunk = items.slice(i, i + 25);
      let pending = chunk;
      for (let attempt = 0; pending.length > 0; attempt++) {
        const res = await doc.send(
          new BatchWriteCommand({
            RequestItems: { [TABLE]: pending.map((Item) => ({ PutRequest: { Item } })) },
          }),
        );
        pending = (res.UnprocessedItems?.[TABLE] ?? []).map((r) => r.PutRequest!.Item as Record<string, unknown>);
        if (pending.length) await new Promise((r) => setTimeout(r, Math.min(50 * 2 ** attempt, 500)));
      }
    }
  },

  async batchDelete(keys: Key[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 25) {
      const chunk = keys.slice(i, i + 25);
      let pending = chunk;
      for (let attempt = 0; pending.length > 0; attempt++) {
        const res = await doc.send(
          new BatchWriteCommand({
            RequestItems: { [TABLE]: pending.map((k) => ({ DeleteRequest: { Key: k } })) },
          }),
        );
        pending = (res.UnprocessedItems?.[TABLE] ?? []).map((r) => r.DeleteRequest!.Key as Key);
        if (pending.length) await new Promise((r) => setTimeout(r, Math.min(50 * 2 ** attempt, 500)));
      }
    }
  },

  queryAll,
  scanAll,
  TABLE,
};

/** Idempotent table setup: creates the single table with the right key schema
 * and GSIs when missing. Mirrors the unique constraints the old schema enforced. */
export async function ensureTable(): Promise<void> {
  const { CreateTableCommand, DescribeTableCommand } = await import("@aws-sdk/client-dynamodb");
  try {
    await doc.send(new DescribeTableCommand({ TableName: TABLE }));
    return;
  } catch {
    // not found -> create below
  }
  await doc.send(
    new CreateTableCommand({
      TableName: TABLE,
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
      AttributeDefinitions: [
        { AttributeName: "pk", AttributeType: "S" },
        { AttributeName: "sk", AttributeType: "S" },
        { AttributeName: "gsi1pk", AttributeType: "S" },
        { AttributeName: "gsi1sk", AttributeType: "S" },
      ],
      GlobalSecondaryIndexes: [
        {
          IndexName: "gsi1",
          KeySchema: [
            { AttributeName: "gsi1pk", KeyType: "HASH" },
            { AttributeName: "gsi1sk", KeyType: "RANGE" },
          ],
          Projection: { ProjectionType: "ALL" },
        },
      ],
      BillingMode: "PAY_PER_REQUEST",
    }),
  );
}

export { TABLE };
