# Ark Web Console

Oxide + Linear high-density management console for Ark Private Cloud OS (Phase 1: Classic Core First).

## Stack

- React 19 + TypeScript + Vite
- Tailwind CSS (`Ark Oxide Dark` Electric Violet zero-green design tokens)
- Zustand (`TransactionStore` + `ClusterStore`)
- ConnectRPC (`@connectrpc/connect`, `@connectrpc/connect-web`, `@bufbuild/protobuf`) wired to `@ark/proto` (`../ark-proto/gen/ts`)
- Playwright & e2e suites (`tests/e2e/ark-core.spec.ts`, `tests/e2e/phase5.e2e.ts`)

## Development

```bash
bun install --frozen-lockfile
bun run dev
```

## Verification

```bash
bunx tsc --noEmit
bun run build
bun ./node_modules/.bin/e2e run --strict-cache
```
