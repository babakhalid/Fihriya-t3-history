import type { ProviderDriverKind, ProviderInstanceId } from "@fihriya/contracts/providerInstance";
import type { ServerProvider } from "@fihriya/contracts/server";
import type * as Stream from "effect/Stream";
import type { ManagedServerProvider } from "@fihriya/provider-core/server/snapshot";

export type ProviderSnapshotSource = {
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly getSnapshot: ManagedServerProvider["getSnapshot"];
  readonly refresh: ManagedServerProvider["refresh"];
  readonly streamChanges: Stream.Stream<ServerProvider>;
};
