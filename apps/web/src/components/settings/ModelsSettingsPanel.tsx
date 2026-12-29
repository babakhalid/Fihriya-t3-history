import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ComputeTarget,
  FoundModel,
  ModelConnection,
  ModelSource,
} from "@t3tools/contracts/experiment";
import { msg, T, useGT, useMessages } from "gt-react";
import { type ReactNode, useState } from "react";

import { useEnvironmentQuery } from "../../state/query";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { failureText } from "../research/useExperiments";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

interface Source {
  readonly source: ModelSource;
  readonly name: string;
  readonly detail: string;
  readonly baseUrl: string;
  readonly key: "none" | "optional" | "needed";
  readonly keyPage?: string;
}

const SOURCES: ReadonlyArray<Source> = [
  {
    source: "huggingface",
    name: "Hugging Face",
    detail: msg("Open models, run by Hugging Face and its partners. Paid from your credits there"),
    baseUrl: "https://router.huggingface.co/v1",
    key: "needed",
    keyPage: "https://huggingface.co/settings/tokens",
  },
  {
    source: "lmstudio",
    name: "LM Studio",
    detail: msg("Models on this computer. Start its server in LM Studio first"),
    baseUrl: "http://127.0.0.1:1234/v1",
    key: "none",
  },
  {
    source: "ollama",
    name: "Ollama",
    detail: msg("Models on this computer, while Ollama is running"),
    baseUrl: "http://127.0.0.1:11434/v1",
    key: "none",
  },
  {
    source: "openai",
    name: msg("Another address"),
    detail: msg("vLLM, llama.cpp, OpenRouter, your lab's server, or anything like OpenAI's API"),
    baseUrl: "",
    key: "optional",
  },
];

const SERVICES = {
  modal: { page: "https://modal.com/settings/tokens" },
  daytona: { page: "https://app.daytona.com/dashboard/keys" },
  "hf-jobs": { page: "https://huggingface.co/settings/tokens" },
  boat: { page: "https://docs.boat.dev" },
} as const;
type Service = keyof typeof SERVICES;
const isService = (id: string): id is Service => Object.hasOwn(SERVICES, id);

export function ModelsSettingsPanel() {
  const environmentId = usePrimaryEnvironmentId();
  return (
    <SettingsPageContainer>
      {environmentId === null ? null : (
        <>
          <ConnectedModels environmentId={environmentId} />
          <Places environmentId={environmentId} />
        </>
      )}
    </SettingsPageContainer>
  );
}

/** Open and local models, and the way to connect them. The first run shows it too. */
export function ConnectedModels({
  environmentId,
  hideTitle = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly hideTitle?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const query = useEnvironmentQuery(
    serverEnvironment.connectedModels({ environmentId, input: {} }),
  );
  const [editing, setEditing] = useState<Source | null>(null);
  const disconnect = useAtomCommand(serverEnvironment.disconnectModels, { reportFailure: false });
  const connections = query.data?.connections ?? [];
  const known = (source: Source) =>
    source.source === "openai"
      ? undefined
      : connections.find((connection) => connection.source === source.source);
  const others = connections.filter(({ source }) => source === "openai");
  const remove = async ({ id }: ModelConnection) => {
    const result = await disconnect({ environmentId, input: { id } });
    query.refresh();
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not disconnect`,
        description: failureText(result),
      });
    }
  };
  const row = (
    key: string,
    name: string,
    detail: string,
    source: Source,
    connection?: ModelConnection,
  ) => (
    <SettingsRow
      key={key}
      title={name}
      description={
        connection === undefined
          ? detail
          : connection.models.map(({ id }) => id.split("/").at(-1)).join(", ")
      }
      control={
        <div className="flex gap-2">
          {connection === undefined ? null : (
            <Button size="sm" variant="ghost-muted" onClick={() => void remove(connection)}>
              <T>Disconnect</T>
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setEditing(source)}>
            {connection === undefined ? gt`Connect` : gt`Change models`}
          </Button>
        </div>
      }
    />
  );
  return (
    <SettingsSection id="connected-models" title={gt`Models`} hideTitle={hideTitle}>
      {others.map((connection) =>
        row(
          connection.id,
          connection.name,
          "",
          { ...SOURCES[3]!, name: connection.name, baseUrl: connection.baseUrl },
          connection,
        ),
      )}
      {SOURCES.map((source) =>
        row(source.source, m(source.name), m(source.detail), source, known(source)),
      )}
      {editing === null ? null : (
        <ConnectModels
          environmentId={environmentId}
          source={editing}
          chosen={
            connections.find(
              ({ source, baseUrl }) => source === editing.source && baseUrl === editing.baseUrl,
            )?.models ?? []
          }
          onClose={(connected) => {
            setEditing(null);
            if (connected) query.refresh();
          }}
        />
      )}
    </SettingsSection>
  );
}

// Commands, which are the same in every language.
const EXAMPLE_SETUP = ["module", "load", "python", "cuda"].join(" ");
const EXAMPLE_SLURM = ["--account=def-prof", "--mem=16G"].join(" ");

const SHOWN_MAX = 200;

/** Asks for the address and the key, shows what is there, and connects the ones that are picked. */
function ConnectModels({
  environmentId,
  source,
  chosen,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly source: Source;
  readonly chosen: ReadonlyArray<FoundModel>;
  readonly onClose: (connected: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [baseUrl, setBaseUrl] = useState(source.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [found, setFound] = useState<ReadonlyArray<FoundModel> | null>(null);
  const [picked, setPicked] = useState<ReadonlyMap<string, FoundModel>>(
    new Map(chosen.map((model) => [model.id, model])),
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const find = useAtomCommand(serverEnvironment.findModels, { reportFailure: false });
  const connect = useAtomCommand(serverEnvironment.connectModels, { reportFailure: false });
  const key = apiKey.trim() === "" ? {} : { apiKey: apiKey.trim() };
  const address = baseUrl.trim();
  const listed = (found ?? []).filter(({ id }) => id.toLowerCase().includes(search.toLowerCase()));

  const look = async () => {
    setBusy(true);
    setError(null);
    const result = await find({
      environmentId,
      input: { source: source.source, baseUrl: address, ...key },
    });
    setBusy(false);
    if (result._tag === "Failure") return setError(failureText(result) ?? gt`Try again.`);
    setFound(result.value.models);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    const name = source.source === "openai" ? new URL(address).host : source.name;
    const result = await connect({
      environmentId,
      input: {
        source: source.source,
        name,
        baseUrl: address,
        ...key,
        models: [...picked.values()],
      },
    });
    setBusy(false);
    if (result._tag === "Failure") return setError(failureText(result) ?? gt`Try again.`);
    onClose(true);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose(false)}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt`Connect ${{ name: m(source.name) }}`}</DialogTitle>
          <DialogDescription>{m(source.detail)}</DialogDescription>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void (found === null ? look() : save());
          }}
        >
          <DialogPanel>
            {source.source === "huggingface" ? null : (
              <Field name={gt`Address`}>
                <Input
                  value={baseUrl}
                  disabled={busy || found !== null}
                  placeholder="https://example.org/v1"
                  aria-label={gt`Address`}
                  onChange={(event) => setBaseUrl(event.currentTarget.value)}
                />
              </Field>
            )}
            {source.key === "none" ? null : (
              <Field
                name={source.key === "needed" ? gt`Access token` : gt`Key, if it needs one`}
                page={source.keyPage}
              >
                <Input
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  disabled={busy || found !== null}
                  placeholder={chosen.length > 0 ? gt`Saved. Leave empty to keep it` : ""}
                  aria-label={gt`Access token`}
                  onChange={(event) => setApiKey(event.currentTarget.value)}
                />
              </Field>
            )}
            {found === null ? null : (
              <>
                <Input
                  type="search"
                  value={search}
                  placeholder={gt`Search ${{ count: found.length }} models`}
                  aria-label={gt`Search models`}
                  onChange={(event) => setSearch(event.currentTarget.value)}
                />
                <div className="overflow-clip rounded-xl border border-border/60">
                  <ScrollArea className="h-64">
                    <ul className="divide-y divide-border/60">
                      {listed.slice(0, SHOWN_MAX).map((model) => (
                        <li key={model.id}>
                          <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent/50">
                            <Checkbox
                              checked={picked.has(model.id)}
                              onCheckedChange={(on) => {
                                const next = new Map(picked);
                                if (on) next.set(model.id, model);
                                else next.delete(model.id);
                                setPicked(next);
                              }}
                            />
                            <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                              {model.id}
                            </span>
                            {model.tools === false ? (
                              <span className="shrink-0 text-xs text-muted-foreground">
                                <T>No tools: for experiments only</T>
                              </span>
                            ) : null}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </ScrollArea>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {source.source === "ollama"
                    ? gt`An agent needs a model that uses tools, and a context length of at least 32,000 tokens in Ollama's settings.`
                    : gt`An agent needs a model that uses tools. The others can still be used in experiments.`}
                </p>
              </>
            )}
            {error === null ? null : (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            )}
          </DialogPanel>
          <DialogFooter>
            {found === null ? (
              <Button type="submit" disabled={busy || !URL.canParse(address)}>
                {busy ? gt`Looking…` : gt`Find models`}
              </Button>
            ) : (
              <Button type="submit" disabled={busy || picked.size === 0}>
                {busy ? gt`Connecting…` : gt`Connect ${{ count: picked.size }}`}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function Places({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.researchCompute({ environmentId, input: {} }),
  );
  const [editing, setEditing] = useState<ComputeTarget | "ssh" | null>(null);
  const disconnect = useAtomCommand(serverEnvironment.disconnectCompute, { reportFailure: false });
  const remove = async ({ id }: ComputeTarget) => {
    const result = await disconnect({ environmentId, input: { id } });
    query.refresh();
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not disconnect`,
        description: failureText(result),
      });
    }
  };
  return (
    <SettingsSection id="compute" title={gt`Where experiments run`}>
      {(query.data?.targets ?? []).map((target) => (
        <SettingsRow
          key={target.id}
          title={target.name}
          description={target.detail}
          control={
            <div className="flex items-center gap-2">
              {target.connected ? (
                <Button size="sm" variant="ghost-muted" onClick={() => void remove(target)}>
                  <T>Disconnect</T>
                </Button>
              ) : null}
              {target.ready ? (
                <span className="text-sm text-success-foreground">
                  {gt({ context: "status, can be used" })`Ready`}
                </span>
              ) : isService(target.id) && !target.connected ? (
                <Button size="sm" variant="outline" onClick={() => setEditing(target)}>
                  <T>Connect</T>
                </Button>
              ) : (
                <span className="text-sm text-muted-foreground">
                  <T>Not ready</T>
                </span>
              )}
            </div>
          }
        />
      ))}
      <SettingsRow
        title={gt`Your cluster or server`}
        description={gt`Any Linux machine you reach with SSH, such as a university cluster with Slurm.`}
        control={
          <Button size="sm" variant="outline" onClick={() => setEditing("ssh")}>
            <T>Add</T>
          </Button>
        }
      />
      {editing === null ? null : (
        <ConnectPlace
          environmentId={environmentId}
          target={editing}
          onClose={(connected) => {
            setEditing(null);
            if (connected) query.refresh();
          }}
        />
      )}
    </SettingsSection>
  );
}

function ConnectPlace({
  environmentId,
  target,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly target: ComputeTarget | "ssh";
  readonly onClose: (connected: boolean) => void;
}) {
  const gt = useGT();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [slurm, setSlurm] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const connect = useAtomCommand(serverEnvironment.connectCompute, { reportFailure: false });
  const value = (name: string) => (values[name] ?? "").trim();
  const input = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <Input
      {...props}
      value={values[name] ?? ""}
      disabled={busy}
      aria-label={label}
      onChange={(event) => setValues({ ...values, [name]: event.currentTarget.value })}
    />
  );
  const service = target !== "ssh" && isService(target.id) ? target.id : null;
  const complete =
    service === "modal"
      ? value("tokenId") && value("tokenSecret")
      : service !== null
        ? value("apiKey")
        : /^[a-z0-9][a-z0-9-]*$/.test(value("name")) && value("host");
  const save = async () => {
    setBusy(true);
    setError(null);
    const result = await connect({
      environmentId,
      input:
        service === "modal"
          ? { kind: service, tokenId: value("tokenId"), tokenSecret: value("tokenSecret") }
          : service !== null
            ? { kind: service, apiKey: value("apiKey") }
            : {
                kind: "ssh",
                name: value("name"),
                host: value("host"),
                setup: value("setup"),
                slurm: slurm ? value("slurm") : null,
              },
    });
    setBusy(false);
    if (result._tag === "Failure") return setError(failureText(result) ?? gt`Try again.`);
    onClose(true);
  };
  const page = service === null ? undefined : SERVICES[service].page;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose(false)}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            {target === "ssh" ? gt`Add a machine` : gt`Connect ${{ name: target.name }}`}
          </DialogTitle>
          <DialogDescription>
            {target === "ssh"
              ? gt`Fihriya uses your own SSH key. If "ssh" with this address works in the Terminal without a password, it works here.`
              : gt`The key stays on this computer. Experiments you approve there are charged to your account.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogPanel>
            {service === "modal" ? (
              <>
                <Field name={gt`Token ID`} page={page}>
                  {input("tokenId", gt`Token ID`, { autoComplete: "off", placeholder: "ak-…" })}
                </Field>
                <Field name={gt`Token secret`}>
                  {input("tokenSecret", gt`Token secret`, {
                    type: "password",
                    autoComplete: "off",
                    placeholder: "as-…",
                  })}
                </Field>
              </>
            ) : service !== null ? (
              <Field name={gt`API key`} page={page}>
                {input("apiKey", gt`API key`, { type: "password", autoComplete: "off" })}
              </Field>
            ) : (
              <>
                <Field name={gt`Name (small letters, digits and dashes)`}>
                  {input("name", gt`Name`, { placeholder: "narval" })}
                </Field>
                <Field name={gt`SSH address`}>
                  {input("host", gt`SSH address`, { placeholder: "user@cluster.example.org" })}
                </Field>
                <Field name={gt`Commands before each run (optional)`}>
                  <Textarea
                    value={values.setup ?? ""}
                    disabled={busy}
                    aria-label={gt`Commands before each run`}
                    placeholder={EXAMPLE_SETUP}
                    onChange={(event) => setValues({ ...values, setup: event.currentTarget.value })}
                  />
                </Field>
                <label className="flex cursor-pointer items-center gap-3 text-sm text-foreground">
                  <Checkbox checked={slurm} onCheckedChange={(on) => setSlurm(on === true)} />
                  <T>It uses Slurm</T>
                </label>
                {slurm ? (
                  <Field name={gt`Options for srun (optional)`}>
                    {input("slurm", gt`Options for srun`, {
                      placeholder: EXAMPLE_SLURM,
                    })}
                  </Field>
                ) : null}
              </>
            )}
            {error === null ? null : (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="submit" disabled={busy || !complete}>
              {target === "ssh" ? gt`Add` : gt`Connect`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function Field({
  name,
  page,
  children,
}: {
  readonly name: string;
  /** Where the key comes from. */
  readonly page?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex justify-between gap-3 text-xs text-muted-foreground">
        {name}
        {page === undefined ? null : (
          <a
            href={page}
            target="_blank"
            rel="noreferrer noopener"
            className="underline underline-offset-2 hover:text-foreground"
          >
            <T>Get one</T>
          </a>
        )}
      </span>
      {children}
    </div>
  );
}
