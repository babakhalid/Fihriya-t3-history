import type { EnvironmentId } from "@fihriya/contracts/baseSchemas";
import type { ResearchTeam } from "@fihriya/contracts/research";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";

import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "../settings/settingsLayout";
import { InlineButton } from "../ui/button";
import { RESEARCH_ROLES } from "./research.logic";
import { ROLE_COPY } from "./roles";
import { useTeamModels } from "./useTeamModels";

/** One row for each role: what it does, and the model that does it. */
export function TeamPicker({
  environmentId,
  team,
  onChange,
  onConnectModels,
  disabled = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly team: ResearchTeam;
  readonly onChange: (team: ResearchTeam) => void;
  /** Where the first run connects models. Without it, a link opens the settings. */
  readonly onConnectModels?: (() => void) | undefined;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { entries, optionsFor } = useTeamModels(environmentId);
  return (
    <>
      <ul className="flex flex-col">
        {RESEARCH_ROLES.map((role) => {
          const { icon: Icon, name, job } = ROLE_COPY[role];
          const selection = team[role];
          return (
            <li key={role} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground">{m(name)}</p>
                <p className="text-xs text-muted-foreground">{m(job)}</p>
              </div>
              <ProviderModelPicker
                environmentId={environmentId}
                activeInstanceId={selection.instanceId}
                model={selection.model}
                lockedProvider={null}
                instanceEntries={entries}
                modelOptionsByInstance={optionsFor(selection)}
                triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                triggerAriaLabel={gt`Model for the ${{ role: m(name) }}`}
                disabled={disabled}
                onInstanceModelChange={(instanceId, model) =>
                  onChange({ ...team, [role]: { instanceId, model } })
                }
              />
            </li>
          );
        })}
      </ul>
      <p className="pt-1 text-xs text-muted-foreground">
        {onConnectModels ? (
          <T>
            Looking for another model?{" "}
            <InlineButton onClick={onConnectModels}>
              Connect Hugging Face or a model on this computer
            </InlineButton>
          </T>
        ) : (
          <T>
            Looking for another model? Connect Hugging Face or a model on this computer in{" "}
            <Link to="/settings/models" className="underline underline-offset-2">
              Models & compute
            </Link>
            .
          </T>
        )}
      </p>
    </>
  );
}
