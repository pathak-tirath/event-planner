declare module "node:sqlite" {
  type SqlValue = null | number | bigint | string | Uint8Array;

  type RunResult = {
    changes: number;
    lastInsertRowid: number | bigint;
  };

  class StatementSync {
    all(...values: SqlValue[]): unknown[];
    get(...values: SqlValue[]): unknown;
    run(...values: SqlValue[]): RunResult;
  }

  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
