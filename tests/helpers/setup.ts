import { beforeEach, vi } from "vitest";
import { createMockDoc } from "./mock-ddb";

// Swap the DynamoDB DocumentClient for the in-memory fake before any module
// under test imports @/db. The db module caches its client on globalThis, so
// we must reset that too for a clean table per test.
const mock = createMockDoc();

type CmdCtor = abstract new (...args: never[]) => unknown;
const wrap = (Ctor: CmdCtor) => {
  const wrapped = class {
    input: Record<string, unknown>;
    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  };
  Object.defineProperty(wrapped, "name", { value: (Ctor as { name?: string }).name ?? "Command" });
  return wrapped as unknown as CmdCtor;
};

vi.mock("@aws-sdk/lib-dynamodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/lib-dynamodb")>();
  return {
    ...actual,
    DynamoDBDocumentClient: { from: () => mock },
    GetCommand: wrap(actual.GetCommand),
    PutCommand: wrap(actual.PutCommand),
    UpdateCommand: wrap(actual.UpdateCommand),
    DeleteCommand: wrap(actual.DeleteCommand),
    QueryCommand: wrap(actual.QueryCommand),
    ScanCommand: wrap(actual.ScanCommand),
    BatchWriteCommand: wrap(actual.BatchWriteCommand),
    BatchGetCommand: wrap(actual.BatchGetCommand),
  } as unknown as typeof actual;
});

vi.mock("@aws-sdk/client-dynamodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-dynamodb")>();
  return {
    ...actual,
    DynamoDBClient: class {
      config: unknown;
      constructor(cfg: unknown) {
        this.config = cfg;
      }
      destroy() {}
    },
    DescribeTableCommand: wrap(actual.DescribeTableCommand),
    CreateTableCommand: wrap(actual.CreateTableCommand),
  } as unknown as typeof actual;
});

beforeEach(() => {
  globalThis.__mockTableCreated = false;
  mock.__table.clear();
});

export { mock };
