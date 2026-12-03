# Ark Web Console

Oxide + Linear high-density management console for Ark Private Cloud OS (Phase 1: Classic Core First).

## Stack

- React 19 + TypeScript + Vite
- Tailwind CSS (`Ark Oxide Dark` Electric Violet zero-green design tokens)
- Zustand (`TransactionStore` + `ClusterStore`)
- ConnectRPC (`@connectrpc/connect`, `@connectrpc/connect-web`, `@bufbuild/protobuf`) wired to `@ark/proto` (`../ark-proto/gen/ts`)
- Playwright E2E suite (`tests/e2e/ark-core.spec.ts`)

## Development

```bash
npm install
npm run dev
```

## Verification

```bash
npx tsc --noEmit
npm run build
npx playwright test
```
