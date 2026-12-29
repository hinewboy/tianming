"""Capture one device sample on stdout. Never extract logs, prompts, or saves."""
import argparse, csv, datetime, re, subprocess, sys

parser = argparse.ArgumentParser()
parser.add_argument("serial")
parser.add_argument("slot", choices=["A", "B"])
parser.add_argument("profile", choices=["极致","高级","中等","低档","保守"])
parser.add_argument("phase", choices=["before","cold","warm","turn","hidden","resume"])
parser.add_argument("iteration", type=int)
args = parser.parse_args()

def shell(*cmd):
    return subprocess.check_output(["adb","-s",args.serial,"shell",*cmd],
                                   timeout=20, text=True).strip()

def number(pattern, text):
    found = re.search(pattern, text)
    return int(found.group(1)) if found else None

chip = shell("getprop","ro.soc.model") or shell("getprop","ro.board.platform")
memory = shell("dumpsys","meminfo","com.tianming.history")
pss = number(r"TOTAL PSS:\s*(\d+)",memory)
if pss is None:
    pss = number(r"\bTOTAL\s+(\d+)",memory)
temperature = number(r"temperature:\s*(-?\d+)",shell("dumpsys","battery"))
ram = number(r"MemTotal:\s+(\d+)",shell("cat","/proc/meminfo"))
csv.writer(sys.stdout).writerow([datetime.datetime.now(datetime.timezone.utc).isoformat(),
    args.slot,chip,ram,args.profile,args.phase,args.iteration,pss,temperature])
