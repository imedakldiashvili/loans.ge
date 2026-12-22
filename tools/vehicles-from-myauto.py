# Regenerates packages/shared/src/vehicles.ts (the auto loan's makes and models) from myauto.ge's app data.
#   1. curl -o other_ka.json https://api2.myauto.ge/appdata/other_ka.json -H "User-Agent: Mozilla/5.0" -H "Origin: https://myauto.ge" -H "Referer: https://myauto.ge/"
#   2. python tools/vehicles-from-myauto.py other_ka.json packages/shared/src/vehicles.ts
# Takes the car makes that have listings on myauto.ge (mainMans) and all their models (model groups);
# the 10 makes with the most listings are the popular ones, shown first (as on myauto.ge).
import json, sys, re
from datetime import date
src, out = sys.argv[1], sys.argv[2]
r = json.load(open(src, encoding='utf-8'))
cnt = {m['man_id']: m['counter'] for m in r['mainMans']}
ws = lambda s: re.sub(r'\s+', ' ', s or '').strip()
makes = {}
for m in r['Mans']:
    if not m.get('is_car') or m['man_id'] not in cnt: continue
    seen = []
    for x in r['Models']:
        if x['man_id'] != m['man_id'] or not x.get('is_car'): continue
        grp = ws(x.get('model_group'))
        # a '…-Series' group (BMW X-Series, M-Series…) hides the models people know (X3, X5): those stay apart
        name = ws(x['model_name']) if (not grp or grp.lower().endswith('-series')) else grp
        if name and name not in seen: seen.append(name)
    if seen: makes[ws(m['man_name'])] = (cnt[m['man_id']], seen)
# the popular makes: the 10 with the most listings, as myauto.ge shows them on top of its list
popular = [mk for mk, _ in sorted(makes.items(), key=lambda kv: -kv[1][0])[:10]]
body = '\n'.join(f"  {json.dumps(mk, ensure_ascii=False)}: {json.dumps(makes[mk][1], ensure_ascii=False)}," for mk in sorted(makes, key=str.lower))
ts = f"""// Car makes and their models, offered in the auto loan's vehicle step (two dropdowns: make, then
// its model). The client shows this list and the API accepts only what is in it.
//
// Source: myauto.ge (api2.myauto.ge/appdata/other_ka.json), taken {date.today().isoformat()}: the car makes that had
// listings on myauto.ge then ({len(makes)}), each with all its models as myauto.ge groups them (a "…-Series" group is
// kept as its separate models, e.g. BMW X3, X5). To refresh,
// take that file again and regenerate the list the same way (tools/vehicles-from-myauto.py). Shown in
// alphabetical order whatever the order here; the popular makes (most listings) also on top.

const LIST: Record<string, readonly string[]> = {{
{body}
}};

/** The popular makes, shown first (myauto.ge's top 10 by listings, most first). */
export const VEHICLE_POPULAR_MAKES: readonly string[] = {json.dumps(popular, ensure_ascii=False)};

const abc = (a: string, b: string) => a.localeCompare(b, 'en', {{ sensitivity: 'base', numeric: true }});

/** Each make's models, in alphabetical order. */
export const VEHICLE_MODELS: Record<string, readonly string[]> = Object.fromEntries(Object.entries(LIST).map(([make, models]) => [make, [...models].sort(abc)]));

/** The makes, in alphabetical order. */
export const VEHICLE_MAKES = Object.keys(LIST).sort(abc);

/** Whether the model is one of the make's. */
export const isVehicleModel = (make: string, model: string): boolean => !!VEHICLE_MODELS[make]?.includes(model);
"""
open(out, 'w', encoding='utf-8', newline='\n').write(ts)
print(len(makes), sum(len(v[1]) for v in makes.values()))
print('top:', ', '.join(f"{k} {v[0]}" for k, v in sorted(makes.items(), key=lambda kv: -kv[1][0])[:20]))
for k in ['Toyota','Hyundai','BMW','Mercedes-Benz']: print(k, len(makes[k][1]), makes[k][1][:12])
