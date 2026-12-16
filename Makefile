.PHONY: dev test lint typecheck build

dev:
	node scripts/dev.mjs

test:
	cd api && python -m pytest
	cd web && npm test

lint:
	python -m compileall -q api/app api/tests db
	cd web && npm run lint

typecheck:
	cd web && npm run typecheck

build:
	cd web && npm run build
