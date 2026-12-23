# Frontend Systems

The [07b review](../../../docs/07b-tempo-handoff.md) keeps v3 journals under separate profile keys. A DEV save records anonymous active intervals in a separate time entry. Restore replays input and issues fresh tickets.

Browser-only support systems for the full-DOM frontend, including local save/load and run export helpers.

`saveLoad.ts` stores v2 snapshots under `holdfast_save_v2`. Load through `loadCampaign(gameData)` before replacing a session. It returns null when absent and throws for legacy, corrupt or incompatible data. The previous `holdfast_save` key remains intact. The DEV review button saves and reloads through this service. See [07a](../../../docs/07a-engine-handoff.md).
