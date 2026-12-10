import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema.js";

export interface DatabaseConnection {
  db: PostgresJsDatabase<typeof schema>;
  close(): Promise<void>;
}

export function openDatabase(connectionString: string): DatabaseConnection {
  const client = postgres(connectionString, { max: 10, idle_timeout: 20 });
  return {
    db: drizzle(client, { schema }),
    close: () => client.end(),
  };
}
