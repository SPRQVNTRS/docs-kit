.PHONY: install build lint typecheck test check clean

install:
	pnpm install

build:
	pnpm run build

lint:
	pnpm run lint

typecheck:
	pnpm run typecheck

test:
	pnpm run test

check:
	pnpm run check

clean:
	rm -rf packages/docs/dist packages/docs/tsconfig.tsbuildinfo
