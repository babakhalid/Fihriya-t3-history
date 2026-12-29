import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { Experiment } from "@fihriya/contracts/experiment";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { type ReactNode, useId, useState } from "react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { FihriyaWordmark } from "../FihriyaWordmark";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import { failureText } from "./useExperiments";

const DEFAULT_RUNS = 5;
const NO_GPU = "none";

/** The researcher's decision on a plan: where it runs, for how long, and how many times. */
export function ExperimentApproval({
  environmentId,
  projectId,
  experiment,
  onDone,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly experiment: Experiment;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const titleId = useId();
  const { id, plan } = experiment;
  const places = useEnvironmentQuery(
    serverEnvironment.researchCompute({ environmentId, input: {} }),
  );
  const targets = places.data?.targets ?? [];
  const [place, setPlace] = useState<string>(plan.compute);
  const [gpu, setGpu] = useState<string | null>(plan.gpu);
  const [minutes, setMinutes] = useState<number | null>(plan.minutes);
  const [runs, setRuns] = useState<number | null>(DEFAULT_RUNS);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const approve = useAtomCommand(serverEnvironment.approveExperiment, { reportFailure: false });
  const decline = useAtomCommand(serverEnvironment.declineExperiment, { reportFailure: false });
  const start = useAtomCommand(serverEnvironment.runExperiment, { reportFailure: false });
  const target = targets.find((each) => each.id === place);
  const gpus = [...new Set([...(plan.gpu === null ? [] : [plan.gpu]), ...(target?.gpus ?? [])])];
  const ready = target?.ready === true && minutes !== null && runs !== null;

  const changePlace = (next: string) => {
    setPlace(next);
    // Each place has its own names for GPUs.
    const offered: ReadonlyArray<string> = targets.find((each) => each.id === next)?.gpus ?? [];
    if (gpu !== null && !offered.includes(gpu)) setGpu(null);
  };
  const send = async (
    action: () => Promise<Awaited<ReturnType<typeof approve>>>,
    failed: string,
  ) => {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: failed, description: failureText(result) });
      return false;
    }
    return true;
  };

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col overflow-clip rounded-2xl border border-border bg-card"
    >
      <div className="flex flex-col gap-3 p-5">
        <FihriyaWordmark aria-hidden className="h-3 w-auto self-start text-foreground" />
        <h3 id={titleId} className="text-lg font-semibold tracking-tight text-foreground">
          {gt`Run this experiment?`}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {place === "local"
            ? gt`It runs on this computer with your account, so it can read your files. The agents may change its code between the runs you allow.`
            : target?.paid
              ? gt`${{ place: target.name }} charges your account for the time it runs. The agents may change its code between the runs you allow.`
              : gt`The agents may change its code between the runs you allow.`}
          {plan.models.length > 0 ? ` ${gt`It calls ${{ models: plan.models.join(", ") }}.`}` : ""}
        </p>
      </div>
      <div className="grid gap-4 border-t border-border/60 p-5 sm:grid-cols-2">
        <Field name={gt`Where`}>
          <Select value={place} onValueChange={(next) => next !== null && changePlace(next)}>
            <SelectTrigger size="sm" className="w-full" aria-label={gt`Where`}>
              <SelectValue>{target?.name ?? place}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {targets.map(({ id: value, name, ready: usable }) => (
                <SelectItem key={value} value={value} disabled={!usable}>
                  {name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>
        <Field name={gt`GPU`}>
          <Select
            value={gpu ?? NO_GPU}
            disabled={gpus.length === 0}
            onValueChange={(next) => setGpu(next === NO_GPU ? null : next)}
          >
            <SelectTrigger size="sm" className="w-full" aria-label={gt`GPU`}>
              <SelectValue>{gpu ?? gt({ context: "no GPU" })`None`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={NO_GPU}>{gt({ context: "no GPU" })`None`}</SelectItem>
              {gpus.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>
        <Field name={gt`Minutes for one run`}>
          <NumberField value={minutes} min={1} max={1440} onValueChange={setMinutes}>
            <NumberFieldGroup>
              <NumberFieldInput aria-label={gt`Minutes for one run`} />
            </NumberFieldGroup>
          </NumberField>
        </Field>
        <Field name={gt`Runs you allow`}>
          <NumberField value={runs} min={1} max={100} onValueChange={setRuns}>
            <NumberFieldGroup>
              <NumberFieldInput aria-label={gt`Runs you allow`} />
            </NumberFieldGroup>
          </NumberField>
        </Field>
        {target !== undefined && !target.ready ? (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {target.detail}.{" "}
            <Link to="/settings/models" className="underline underline-offset-2">
              <T>Set it up</T>
            </Link>
          </p>
        ) : null}
      </div>
      {declining ? (
        <form
          className="flex items-center gap-2 border-t border-border/60 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send(
              () => decline({ environmentId, input: { projectId, id, reason } }),
              gt`Your answer was not saved`,
            ).then((saved) => saved && onDone());
          }}
        >
          <Input
            autoFocus
            value={reason}
            disabled={busy}
            aria-label={gt`What should change?`}
            placeholder={gt`What should change? (optional)`}
            onChange={(event) => setReason(event.currentTarget.value)}
          />
          <Button type="button" variant="ghost" onClick={() => setDeclining(false)}>
            <T>Back</T>
          </Button>
          <Button type="submit" disabled={busy}>
            <T>Decline</T>
          </Button>
        </form>
      ) : (
        <div className="flex justify-end gap-2 border-t border-border/60 p-3">
          <Button variant="ghost" disabled={busy} onClick={() => setDeclining(true)}>
            <T>Decline</T>
          </Button>
          <Button
            disabled={busy || !ready}
            onClick={() => {
              if (!ready) return;
              const input = {
                projectId,
                id,
                command: plan.command,
                compute: target.id,
                gpu: gpus.length === 0 ? null : gpu,
                minutes,
                runs,
              };
              void send(
                () => approve({ environmentId, input }),
                gt`Your approval was not saved`,
              ).then(async (saved) => {
                if (!saved) return;
                await send(
                  () => start({ environmentId, input: { projectId, id } }),
                  gt`Approved, but the run did not start`,
                );
                onDone();
              });
            }}
          >
            <T>Approve and run</T>
          </Button>
        </div>
      )}
    </section>
  );
}

function Field({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{name}</span>
      {children}
    </div>
  );
}
