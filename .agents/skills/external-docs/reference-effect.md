# Effect

These links point to the source documentation for `effect@4.2.2`. The package also ships annotated examples under `node_modules/effect/ai-docs` and declarations under `node_modules/effect/dist`.

## Effect Schema

- [Schema.Struct](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Schema.ts#L3570-L3610) (L3570–3610) and [Schema.Union and Literals](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Schema.ts#L4967-L5059) (L4967–5059) — describe the two families of CardBoard files and tagged column payloads. Derive readonly migration inputs with `typeof schema.Type`.
- [Schema.decodeUnknownResult](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Schema.ts#L1711-L1746) (L1711–1746) and [Schema.is](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Schema.ts#L1429-L1466) (L1429–1466) — validate untrusted settings synchronously and distinguish malformed data from an unsupported version. Reuse the decoder across loads and writes.
- [Schema.decode](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Schema.ts#L5765-L5810) (L5765–5810) and [Schema.makeFilter](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Schema.ts#L6748-L6795) (L6748–6795) — normalize tags during decoding and report a repeated special column at the offending array index.

## Commands and concurrency

- [Effect.tryPromise](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Effect.ts#L1028-L1065) (L1028–1065) and [Effect.matchEffect](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Effect.ts#L6150-L6205) (L6150–6205) — map rejected Obsidian operations into typed errors and dispatch success or failure messages. Interruptions and defects are distinct from typed failures.
- [Semaphore.withPermit](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Semaphore.ts#L90-L106) (L90–106) and [Effect.suspend](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Effect.ts#L1158-L1224) (L1158–1224) — acquire one permit before evaluating a settings change against the latest committed model. The permit covers the write and the result message, and is released on failure too.
- [Clock.currentTimeMillis](https://github.com/Effect-TS/effect/blob/41ae3ce37fa43400c9ec758dfaaaa07ee7708e82/packages/effect/src/Clock.ts#L234-L273) (L234–273) — take a single wall-clock reading in the command so a parent and subtask receive the same completion time and the Markdown transform is deterministic.
