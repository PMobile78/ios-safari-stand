# python3 trace.py <dir> <scenario> : every change of what Safari shows, to see jumps
import json,sys
d,name=sys.argv[1:3]
steps=[l.rstrip('\n').split(' ',2) for l in open(f'{d}/steps.log')]
mine=[(float(t),x) for t,s,x in steps if s==name]
if not mine: sys.exit(f'{name}: no such scenario')
lo,hi=mine[0][0]-60,mine[-1][0]+3
fix='fix=0' if name.startswith('before') else 'fix=1'
rows=[json.loads(l) for l in open(f'{d}/page.log')]
queries=[]
for x in rows:
    if lo<x['at']<hi and fix in x['query'] and x['query'] not in queries: queries.append(x['query'])
q=queries[-1]; rows=[x for x in rows if x['query']==q and x['at']<hi]
events=[(x['at'],'P',x) for x in rows]+[(t,'S',x) for t,x in mine if ' shot ' not in ' '+x and not x.startswith('shot')]
t0=mine[0][0]; prev=None; moves=0; prev_top=None
for at,kind,x in sorted(events,key=lambda e:e[0]):
    if kind=='S': print('%7.2f  -- %s'%(at-t0,x[:120])); continue
    k=(x['vv']['height'],x['vv']['top'],x['insetTop'],x['insetBottom'],json.dumps(x.get('paper')))
    if k!=prev: print('%7.2f  %-9s visible %s moved %s inset %s/%s window %s'%(at-t0,x['why'],x['vv']['height'],x['vv']['top'],x['insetTop'],x['insetBottom'],x.get('paper')))
    prev=k
