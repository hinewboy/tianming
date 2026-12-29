"""Report W22 nearest-rank latencies. This does not certify a release."""
import csv, json, math, sys
from collections import defaultdict
from pathlib import Path

def summarize(path):
    samples = defaultdict(dict)
    chips = {}
    with Path(path).open(encoding="utf-8-sig",newline="") as source:
        for row in csv.DictReader(source):
            slot, chip = row["slot"], row["soc"].strip()
            if slot not in ("A","B") or not chip or chips.setdefault(slot,chip)!=chip:
                raise ValueError("Missing or inconsistent device identity")
            key = slot,row["profile"],row["phase"]
            index = int(row["iteration"])
            if index in samples[key]:
                raise ValueError(f"Duplicate sample {key} {index}")
            samples[key][index] = row
    result = []
    for slot in ("A","B"):
        for profile in ("中等","保守","低档","高级","极致"):
            data = {"slot":slot,"soc":chips.get(slot),"profile":profile}
            complete = True
            within = True
            for phase,field,count,limit in [
                ("cold","startupMs",10,None),("warm","firstTextMs",50,5000),
                ("warm","fullTextMs",50,20000),("turn","turnMs",30,15000)]:
                rows = samples[slot,profile,phase].values()
                values = sorted(float(r[field]) for r in rows if r.get(field))
                if any(not math.isfinite(x) or x<=0 for x in values):
                    raise ValueError(f"Invalid timing {field}")
                enough = len(values)>=count and len(values)==len(rows)
                complete &= enough
                p90 = values[math.ceil(len(values)*.9)-1] if enough else None
                data[field] = {"n":len(values),"p90":p90}
                if limit and enough:
                    within &= p90<=limit
            data["mediumLatencyPass"] = within if profile=="中等" and complete else None
            result.append(data)
    return {"distinctChips":len(set(chips.values()))==2,"rows":result}

if __name__=="__main__":
    print(json.dumps(summarize(sys.argv[1]),ensure_ascii=False,indent=2))
