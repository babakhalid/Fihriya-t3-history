import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import {
  FihriyaProjectFile,
  FIHRIYA_PROJECT_FILE_SCHEMA_URL,
} from "@fihriya/contracts/fihriyaProjectFile";

import { fromLenientJson } from "./schemaJson.ts";

export const FihriyaProjectFileFromJson = fromLenientJson(FihriyaProjectFile);

const decodeFihriyaProjectFile = Schema.decodeExit(FihriyaProjectFileFromJson);

export function parseFihriyaProjectFile(contents: string): FihriyaProjectFile | null {
  const decoded = decodeFihriyaProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}

export function buildFihriyaProjectFileJsonSchema(): Record<string, unknown> {
  const document = Schema.toJsonSchemaDocument(FihriyaProjectFile, { onExcessProperty: "error" });
  const jsonSchema: Record<string, unknown> = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: FIHRIYA_PROJECT_FILE_SCHEMA_URL,
    ...document.schema,
  };
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    jsonSchema.$defs = document.definitions;
  }
  return jsonSchema;
}
