import type { PoolConnection } from "mysql2/promise";

export type DbRecord = Record<string, any>;

export type TransactionClient = PoolConnection & {
  [model: string]: any;
};

export class Decimal {
  private readonly value: string;
  constructor(val: number | string | bigint | Decimal) {
    this.value = String(val);
  }
  toString() {
    return this.value;
  }
  toNumber() {
    return Number(this.value);
  }
  valueOf() {
    return Number(this.value);
  }
}

export class DbRequestError extends Error {
  code: string;
  meta?: Record<string, unknown>;
  constructor(message: string, code = "DB_ERROR", meta?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.meta = meta;
  }
}

export namespace DbTypes {
  export type TransactionClient = import("./mysql-client").MysqlClient;
  export type InputJsonValue = unknown;
  export type JsonValue = unknown;
  export type Decimal = number | string;
  export const Decimal = globalThis.Number;
  export const PrismaClientKnownRequestError = DbRequestError;
  export const TransactionIsolationLevel = {
    ReadUncommitted: "READ UNCOMMITTED",
    ReadCommitted: "READ COMMITTED",
    RepeatableRead: "REPEATABLE READ",
    Serializable: "SERIALIZABLE",
  } as const;
  export type SortOrder = "asc" | "desc";

  export type EmployeeWhereInput = Record<string, any>;
  export type EmployeeOrderByWithRelationInput = Record<string, any>;
  export type EmployeeRegistrationWhereInput = Record<string, any>;
  export type EmployeeDocumentWhereInput = Record<string, any>;
  export type LoanWhereInput = Record<string, any>;
  export type LoanDocumentWhereInput = Record<string, any>;
  export type LocationWhereInput = Record<string, any>;
  export type UserWhereInput = Record<string, any>;
  export type AuditLogWhereInput = Record<string, any>;
  export type JobApplicationWhereInput = Record<string, any>;
  export type NotificationWhereInput = Record<string, any>;
  export type RoleWhereInput = Record<string, any>;
  export type EmployeeUpdateInput = Record<string, any>;
  export type EmployeeCreateInput = Record<string, any>;
}
