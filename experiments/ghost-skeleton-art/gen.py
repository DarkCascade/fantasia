#!/usr/bin/env python3 -I
"""Ghost skeleton art: submit Meshy text-to-3D previews (geometry only), poll, download GLBs to raw/.

The skeleton is built from SEPARATE bone pieces (not one rigged body) because Riffle & Raid's
ragdoll explodes a fighter into its individual meshes; one skinned mesh would burst as a single
lump. Textures are not wanted either (the game draws the bones as a translucent glowing material),
so only the untextured preview is generated.

No API key handling: in the cloud sandbox the proxy authenticates api.meshy.ai.
Usage: python3 -I gen.py [name ...]   (default: every piece with no raw/<name>.glb yet)
"""
import json, os, subprocess, sys, time, urllib.request

API = "https://api.meshy.ai/openapi/v2/text-to-3d"
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")
STYLE = ("stylized chunky cartoon game asset, smooth simplified bone shapes, bone white, "
         "single isolated prop, centered, no ground plane, no base, no stand, no pedestal")

PIECES = {
  "skull": "a cartoon undead human skull with a separate lower jaw and a few teeth, big hollow round eye sockets, " + STYLE,
  "ribcage": "a cartoon human rib cage with a short section of spine and two collarbones, chest only, no skull, no arms, no pelvis, " + STYLE,
  "pelvis": "a cartoon human pelvis bone with the base of the spine, " + STYLE,
  "arm": "a single cartoon skeleton arm hanging straight down, upper arm bone, forearm bones and a skeletal hand with fingers, vertical, no shoulder blade, no ribs, " + STYLE,
  "leg": "a single cartoon skeleton leg standing straight, thigh bone, kneecap, shin bones and a skeletal foot, vertical, no pelvis, " + STYLE,
  "sword": "a rusty chipped short broadsword with a plain cross guard and a leather wrapped grip, blade pointing up, " + STYLE,
}

def curl(*a):
    return subprocess.run(["curl", "-sS", "-m", "90", *a], capture_output=True, text=True, check=True).stdout

def submit(name, prompt):
    body = {"mode": "preview", "ai_model": "meshy-6", "prompt": prompt, "topology": "triangle",
            "should_remesh": True, "target_polycount": 4000, "symmetry_mode": "auto"}
    out = curl("-X", "POST", API, "-H", "Content-Type: application/json", "-d", json.dumps(body))
    tid = json.loads(out)["result"]
    print(name, "->", tid, flush=True)
    return tid

def main():
    want = sys.argv[1:] or [n for n in PIECES if not os.path.exists(f"{RAW}/{n}.glb")]
    ids = {n: submit(n, PIECES[n]) for n in want}
    json.dump(ids, open(f"{HERE}/task_ids_{int(time.time())}.json", "w"), indent=1)
    pending = dict(ids)
    while pending:
        time.sleep(10)
        for n, tid in list(pending.items()):
            t = json.loads(curl(f"{API}/{tid}"))
            if t["status"] == "SUCCEEDED":
                urllib.request.urlretrieve(t["model_urls"]["glb"], f"{RAW}/{n}.glb")
                print("saved", n, t.get("consumed_credits", ""), flush=True); del pending[n]
            elif t["status"] in ("FAILED", "CANCELED"):
                print("FAILED", n, t.get("task_error")); del pending[n]
            else:
                print(n, t["status"], t.get("progress"), flush=True)

main()
