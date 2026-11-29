PY := .venv/bin/python

.PHONY: setup data build export test app

setup:
	python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

data:
	test -d data/.git || (git clone --depth 1 --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git data && cd data && git sparse-checkout set --no-cone /README.md /LICENSE.md '/meta/*' '/val/*' '/val-ability-supplements/*')

build:
	$(PY) -m pipeline.load

export:
	$(PY) -m export.run

test:
	$(PY) -m pytest -q

app:
	@echo "app not built yet"
