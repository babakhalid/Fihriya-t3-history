import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@fihriya/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const createdAt = "2026-12-01T00:00:00.000Z";

it.layer(NodeSqliteClient.layer({ filename: ":memory:" }))("191_RenameToFihriya", (it) => {
  it.effect("renames links and tools in saved chats, and leaves places on disk alone", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 190 });
      const payload = {
        text: "[Chat](t3-thread://v2/env/one) in result3_a",
        tool: "mcp__t3-code__t3_thread_read",
        server: "t3-code",
        ref: "refs/t3/orchestration-v2/checkpoints/a",
        cwd: "/worktrees/t3-1234abcd",
      };
      yield* sql`
        INSERT INTO orchestration_v2_projection_messages (
          message_id, thread_id, role, streaming, created_at, updated_at, payload_json
        ) VALUES ('m', 't', 'user', 0, ${createdAt}, ${createdAt}, ${JSON.stringify(payload)})
      `;

      yield* runMigrations({ toMigrationInclusive: 191 });

      const [row] = yield* sql<{ readonly payload_json: string }>`
        SELECT payload_json FROM orchestration_v2_projection_messages
      `;
      assert.deepEqual(JSON.parse(row!.payload_json), {
        ...payload,
        text: "[Chat](fihriya-thread://v2/env/one) in result3_a",
        tool: "mcp__fihriya-app__fihriya_thread_read",
        server: "fihriya-app",
      });
    }),
  );
});
