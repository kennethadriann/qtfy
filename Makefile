PY := .venv/bin/python

.PHONY: local setup data build winprob marts all export test app app-test check-license

setup:
	python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

STL_DATA_DIR ?= ../stl-hackathon-2026-grid-starter

# GRID data lives NEXT TO the project, never inside it (starter repo AGENTS.md).
data:
	test -d $(STL_DATA_DIR)/.git || (git clone --depth 1 --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git $(STL_DATA_DIR) && cd $(STL_DATA_DIR) && git sparse-checkout set --no-cone /README.md /LICENSE.md /AGENTS.md '/meta/*' '/val/*' '/val-ability-supplements/*')

# Must print nothing before any push.
check-license:
	@git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb|csv)$$|stl-hackathon-2026-grid-starter|^build/' && echo 'DATA FILES TRACKED - DO NOT PUSH' && exit 1 || echo 'ok: no data files tracked'

build:
	$(PY) -m pipeline.load

winprob:
	$(PY) -m pipeline.winprob

marts:
	$(PY) -m pipeline.marts

all: build winprob marts export

export:
	$(PY) -m export.run

# Per-match and per-round views for the local demo only. Output stays in build/ (gitignored).
local:
	$(PY) -m export.local

test:
	$(PY) -m pytest -q
	$(MAKE) app-test

app:
	cd app && npm run dev

app-test:
	cd app && npm test
