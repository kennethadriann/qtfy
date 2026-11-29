"""Build marts (models 40-89) on top of fct_winprob. usage: python -m pipeline.marts"""
import duckdb

from pipeline.config import DB_PATH
from pipeline.load import CORE, run_models


def main():
    con = duckdb.connect(str(DB_PATH))
    run_models(con, lambda n: not CORE(n))
    con.close()


if __name__ == "__main__":
    main()
