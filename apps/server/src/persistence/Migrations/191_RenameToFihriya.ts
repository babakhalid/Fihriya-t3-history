import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Names that chats from before the app was renamed hold: links, and the tools their steps used.
 * Checkpoint refs and worktree folders keep their old names, which exist on disk.
 */
const RENAMES = [
  ["t3-thread://", "fihriya-thread://"],
  ["t3-context://", "fihriya-context://"],
  ["t3-citation://", "fihriya-citation://"],
  ["mcp__t3-code__", "mcp__fihriya-app__"],
  ['"t3-code', '"fihriya-app'],
  ['"t3_', '"fihriya_'],
  ["__t3_", "__fihriya_"],
] as const;

const TABLES = [
  "orchestration_events",
  "orchestration_v2_projection_messages",
  "orchestration_v2_projection_nodes",
  "orchestration_v2_projection_subagents",
  "orchestration_v2_projection_threads",
  "orchestration_v2_projection_turn_items",
] as const;

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  for (const table of TABLES) {
    for (const [from, to] of RENAMES) {
      yield* sql`
        UPDATE ${sql(table)}
        SET payload_json = replace(payload_json, ${from}, ${to})
        WHERE instr(payload_json, ${from}) > 0
      `;
    }
  }
});
