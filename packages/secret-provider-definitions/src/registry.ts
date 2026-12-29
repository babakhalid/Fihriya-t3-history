import { makeSecretProviderDefinitionRegistry } from "@fihriya/secret-provider-core/shared/definition";
import * as OnePassword from "@fihriya/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
