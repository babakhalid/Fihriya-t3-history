import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@fihriya/contracts/baseSchemas";
import type { ModelSelection } from "@fihriya/contracts/modelSelection";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import {
  EMPTY_SERVER_PROVIDERS,
  environmentProvidersIgnoringCheckedAtAtom,
} from "../../state/server";

/** The agents on this computer that can join a team, and each one's default model. */
export function useTeamModels(environmentId: EnvironmentId) {
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(environmentProvidersIgnoringCheckedAtAtom(environmentId)) ??
    EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const defaults = entries
    .filter((entry) => entry.enabled && entry.installed && entry.status === "ready")
    .flatMap((entry): ReadonlyArray<ModelSelection> => {
      const model = entry.models.find((candidate) => candidate.isDefault) ?? entry.models[0];
      return model === undefined ? [] : [{ instanceId: entry.instanceId, model: model.slug }];
    });
  return {
    entries,
    defaults,
    optionsFor: (selection: ModelSelection) =>
      getCustomModelOptionsByInstance(settings, providers, selection.instanceId, selection.model, {
        keepHiddenSelection: true,
      }),
  };
}
