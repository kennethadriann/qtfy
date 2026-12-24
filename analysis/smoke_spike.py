"""Can we tell where a smoke lands? The feed has no landing point, only where the caster stood and aimed.
Finds points where aim lines cross in half the games, then counts how many smokes in the other games (and from
areas left out of the fit) aim at one within 1.5 degrees. Chance = the same smokes with the aim turned 10 to 25 degrees.
2026-12-25: Omen 58-73% vs 10-18%. Clove and Astra are near chance: they place smokes on a map screen.
usage: python -m analysis.smoke_spike dark-cover lotus,haven
"""
import sys

import duckdb
import numpy as np

from pipeline.config import DB_PATH

AB=sys.argv[1];MAPS=sys.argv[2].split(',')
c=duckdb.connect(str(DB_PATH),read_only=True);rng=np.random.default_rng(1)
TOL=np.radians(1.5);DMIN,DMAX=500,8000
def err(P,A,T):  # casts x targets: abs angle error, inf outside range
    d=T[None]-P[:,None];r=np.hypot(d[...,0],d[...,1]);a=np.arctan2(d[...,1],d[...,0])-A[:,None]
    e=np.abs((a+np.pi)%(2*np.pi)-np.pi);e[(r<DMIN)|(r>DMAX)]=9;return e
def fit(P,A,G,K=14):
    H=err(P,A,G)<TOL;left=np.ones(len(P),bool);out=[]
    # expected hits if aims were spread evenly within each cast's own +-20 degrees
    W=np.zeros(len(G))
    for off in np.radians([-20,-14,-8,8,14,20]): W+=(err(P,A+off,G)<TOL).sum(0)/6
    for _ in range(K):
        s=H[left].sum(0)-W*left.mean();i=int(s.argmax());out.append(i);left&=~H[:,i]
    return G[out]
def share(P,A,T): return (err(P,A,T).min(1)<TOL).mean()
def null(P,A,T): return np.mean([share(P,A+o,T) for o in np.radians([-25,-17,-10,10,17,25])])
for m in MAPS:
  for side in ('attacker','defender'):
    rows=c.execute("""select f.x,f.y,f.view_x,f.view_y,f.game_id,z.zone from fct_ability_casts f join fct_cast_zones z using(event_id) join dim_games g on g.game_id=f.game_id
      where f.ability=? and f.has_supplement and g.map=? and f.side=? and f.phase='live'""",[AB,m,side]).fetchall()
    if len(rows)<400: continue
    P=np.array([[r[0],r[1]] for r in rows]);A=np.arctan2([r[3] for r in rows],[r[2] for r in rows]);g=np.array([r[4] for r in rows]);z=np.array([r[5] for r in rows])
    k=np.array(c.execute("select x,y from dim_callouts where map=?",[m]).fetchall());lo,hi=k.min(0)-800,k.max(0)+800
    G=np.stack(np.meshgrid(np.arange(lo[0],hi[0],150),np.arange(lo[1],hi[1],150)),-1).reshape(-1,2)
    gs=rng.permutation(np.unique(g));tr=np.isin(g,gs[:len(gs)//2]);sub=np.where(tr)[0][:2500]
    T=fit(P[sub],A[sub],G);te=~tr
    # targets learned with one area left out, tested on that area
    zs=[u for u in np.unique(z) if (z==u).sum()>150];lz=[]
    for u in zs[:5]:
        s=np.where(tr&(z!=u))[0][:1500];q=te&(z==u)
        if len(s)>300 and q.sum()>40: TT=fit(P[s],A[s],G);lz.append((share(P[q],A[q],TT),null(P[q],A[q],TT),q.sum()))
    L=np.array(lz) if lz else np.zeros((1,3))
    print(f"{m:8}{side[:3]} casts {len(P):6} new games: on a spot {share(P[te],A[te],T):.0%} vs chance {null(P[te],A[te],T):.0%} | from new areas {np.average(L[:,0],weights=L[:,2]+1e-9):.0%} vs {np.average(L[:,1],weights=L[:,2]+1e-9):.0%} ({len(lz)} areas)",flush=True)
