// Minimal in-memory DynamoDB DocumentClient fake for unit tests.
// Supports the operations the data layer uses: Get, Put, Update, Delete,
// Query (pk = :v), Scan (sk = :s), BatchWrite, BatchGet, DescribeTable, CreateTable.
// `vi` is imported lazily so this helper also works outside vitest (probe scripts).
import type { Item } from "./mock-ddb-types";

type Table = Map<string, Item>;
const keyOf = (item: Item) => `${item.pk}|${item.sk}`;

// `vi.fn` is only available under vitest; fall back to a plain async function
// when this helper is used from a probe script.
type SendFn = (cmd: { input: Record<string, unknown> }) => Promise<Record<string, unknown>>;
function makeSend(fn: SendFn): SendFn & { __isMock?: boolean } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { vi } = require("vitest") as typeof import("vitest");
    return vi.fn(fn);
  } catch {
    return fn;
  }
}

export function createMockDoc() {
  const table: Table = new Map();

  const matchExpr = (item: Item, expr: string | undefined, values: Record<string, unknown> | undefined, names?: Record<string, string>) => {
    if (!expr) return true;
    const resolve = (token: string): unknown => {
      if (token.startsWith(":")) return values?.[token];
      if (token.startsWith("#")) return item[names?.[token] ?? token.slice(1)];
      return token === "true" ? true : token === "false" ? false : token;
    };
    // Supported forms: "a = :v", "a <> :v", "a IN (:v1, :v2)", "attribute_not_exists(a)"
    const notExists = /attribute_not_exists\(([^)]+)\)/.exec(expr);
    if (notExists) {
      const attr = names?.[notExists[1]] ?? notExists[1].slice(1);
      return item[attr] === undefined;
    }
    const inMatch = /(#?\w+)\s+IN\s*\(([^)]+)\)/.exec(expr);
    if (inMatch) {
      const attr = names?.[inMatch[1].trim()] ?? inMatch[1].trim().replace(/^#/, "");
      const list = inMatch[2].split(",").map((t) => resolve(t.trim()));
      return list.includes(item[attr]);
    }
    const cmp = /(#?\w+)\s*(=|<>)\s*(:\w+)/.exec(expr);
    if (cmp) {
      const attr = names?.[cmp[1]] ?? cmp[1].replace(/^#/, "");
      const left = item[attr];
      const right = resolve(cmp[3]);
      return cmp[2] === "=" ? left === right : left !== right;
    }
    throw new Error(`mock: unsupported filter expression: ${expr}`);
  };

  return {
    __table: table,
    send: makeSend(async (cmd: { input: Record<string, unknown> }) => {
      const name = (cmd as unknown as { constructor: { name?: string } }).constructor?.name ?? "";
      const input = cmd.input;
      const tableName = input.TableName as string;
      if (name === "DescribeTableCommand") {
        if (!globalThis.__mockTableCreated) {
          const err = new Error("Table not found") as Error & { name: string };
          err.name = "ResourceNotFoundException";
          throw err;
        }
        return { Table: { TableName: tableName } };
      }
      if (name === "CreateTableCommand") {
        globalThis.__mockTableCreated = true;
        return { TableDescription: {} };
      }
      if (name === "GetCommand") {
        const key = input.Key as Item;
        const item = table.get(`${key.pk}|${key.sk}`);
        return { Item: item ? structuredClone(item) : undefined };
      }
      if (name === "PutCommand") {
        const item = input.Item as Item;
        const condition = input.ConditionExpression as string | undefined;
        if (condition && condition.includes("attribute_not_exists")) {
          const attr = /attribute_not_exists\(([^)]+)\)/.exec(condition)![1].replace(/^#/, "");
          if (table.has(keyOf(item))) {
            const err = new Error("The conditional request failed") as Error & { name: string };
            err.name = "ConditionalCheckFailedException";
            throw err;
          }
        }
        table.set(keyOf(item), structuredClone(item));
        return {};
      }
      if (name === "UpdateCommand") {
        const key = input.Key as Item;
        const existing = table.get(`${key.pk}|${key.sk}`);
        if (!existing) return {};
        const updateExpr = input.UpdateExpression as string;
        const names = (input.ExpressionAttributeNames ?? {}) as Record<string, string>;
        const values = (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
        const setPart = updateExpr.replace(/^SET\s*/, "");
        for (const pair of setPart.split(",")) {
          const m = /(#\w+)\s*=\s*(:\w+)/.exec(pair.trim());
          if (!m) continue;
          const attr = names[m[1]] ?? m[1].slice(1);
          existing[attr] = structuredClone(values[m[2]]);
        }
        return {};
      }
      if (name === "DeleteCommand") {
        const key = input.Key as Item;
        table.delete(`${key.pk}|${key.sk}`);
        return {};
      }
      if (name === "QueryCommand") {
        const values = (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
        const names = (input.ExpressionAttributeNames ?? {}) as Record<string, string>;
        const keyCond = input.KeyConditionExpression as string;
        const pkMatch = /pk\s*=\s*(:\w+)/.exec(keyCond);
        if (!pkMatch) throw new Error(`mock: unsupported key condition: ${keyCond}`);
        const pk = values[pkMatch[1]];
        let items = [...table.values()].filter((it) => it.pk === pk);
        const filter = input.FilterExpression as string | undefined;
        items = items.filter((it) => matchExpr(it, filter, values, names));
        const forward = (input.ScanIndexForward as boolean) ?? true;
        items.sort((a, b) => {
          const ask = String(a.sk);
          const bsk = String(b.sk);
          return forward ? (ask > bsk ? 1 : -1) : ask > bsk ? -1 : 1;
        });
        return { Items: structuredClone(items), Count: items.length };
      }
      if (name === "ScanCommand") {
        const values = (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
        const names = (input.ExpressionAttributeNames ?? {}) as Record<string, string>;
        let items = [...table.values()];
        const filter = input.FilterExpression as string | undefined;
        items = items.filter((it) => matchExpr(it, filter, values, names));
        return { Items: structuredClone(items), Count: items.length };
      }
      if (name === "BatchWriteCommand") {
        const allRequests = input.RequestItems as Record<string, { PutRequest?: { Item: Item }; DeleteRequest?: { Key: Item } }[]>;
        const requests = allRequests[tableName] ?? Object.values(allRequests)[0] ?? [];
        for (const r of requests) {
          if (r.PutRequest) table.set(keyOf(r.PutRequest.Item), structuredClone(r.PutRequest.Item));
          if (r.DeleteRequest) table.delete(`${r.DeleteRequest.Key.pk}|${r.DeleteRequest.Key.sk}`);
        }
        return { UnprocessedItems: {} };
      }
      if (name === "BatchGetCommand") {
        const allRequests = input.RequestItems as Record<string, { Keys: Item[] }>;
        const requestTable = allRequests[tableName] ? tableName : Object.keys(allRequests)[0];
        const keys = (allRequests[requestTable] ?? { Keys: [] }).Keys ?? [];
        const items = keys
          .map((k) => table.get(`${k.pk}|${k.sk}`))
          .filter((it): it is Item => !!it)
          .map((it) => structuredClone(it));
        return { Responses: { [requestTable]: items } };
      }
      throw new Error(`mock: unsupported command: ${name}`);
    }),
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __mockTableCreated: boolean | undefined;
}
