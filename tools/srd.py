#!/usr/bin/env python3
"""Makes web/srd/*.json (monsters, spells, classes, equipment, rules) from the 2024 SRD data in
https://github.com/5e-bits/5e-database (folder src/2024/en).

    python3 -I tools/srd.py path/to/5e-database/src/2024/en web/srd

The rules text is from the System Reference Document 5.2.1 by Wizards of the Coast, CC-BY-4.0
(see web/srd/LICENSE.txt). Only what's in the SRD is here; nothing else from the books."""
import json, os, re, sys

src, out = sys.argv[1], sys.argv[2]
load = lambda f: json.load(open(os.path.join(src, f"5e-SRD-{f}.json"), encoding="utf-8"))
raw = {f: load(f) for f in ("Monsters", "Spells", "Classes", "Species", "Subspecies", "Backgrounds", "Equipment", "Feats", "Features",
                            "Traits", "Levels", "Subclasses", "Magic-Items", "Conditions", "Skills", "Weapon-Mastery-Properties", "Weapon-Properties")}

# the source came out of a PDF, so some words are still split at a line end ("Ar- mor")
corpus = set(re.findall(r"[a-z]+", json.dumps(list(raw.values()), ensure_ascii=False).lower()))
def fix(t):
    if isinstance(t, list): t = "\n".join(t)
    def join(m):
        w = m.group(1) + m.group(2)
        return w if w.lower() in corpus else m.group(0)
    return re.sub(r"\b([A-Za-z]+)- ([a-z]+)\b", join, t or "").strip()

AB = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]
def acts(xs):
    r = []
    for a in xs or []:
        d = fix(a.get("desc", ""))
        u = a.get("usage") or {}
        n = a["name"]
        if u.get("type") == "per day" and "/day" not in n.lower(): n += f" ({u.get('times')}/Day)"
        elif "recharge on roll" in u.get("type", "") and "recharge" not in n.lower(): n += f" (Recharge {u.get('min_value')}–6)" if u.get("min_value") != 6 else " (Recharge 6)"
        sc = a.get("spellcasting")
        if sc and sc.get("spells"):
            by = {}
            for s in sc["spells"]:
                us = s.get("usage") or {}
                k = "At Will" if us.get("type") == "at will" else f"{us.get('times')}/Day Each" if us.get("times") else "Other"
                by.setdefault(k, []).append(s["name"])
            if set(by) != {"Other"} and not any(k in d for k in by): d += "\n" + "\n".join(f"**{k}:** {', '.join(v)}" for k, v in by.items())
        e = {"n": n, "d": d}
        if a.get("attack_bonus") is not None: e["hit"] = a["attack_bonus"]
        dm = [[x["damage_dice"], (x.get("damage_type") or {}).get("name", "")] for x in a.get("damage") or [] if x.get("damage_dice")]
        if dm: e["dmg"] = dm
        r.append(e)
    return r

mons = []
for m in raw["Monsters"]:
    sv, sk = {}, {}
    for p in m["proficiencies"]:
        i = p["proficiency"]["index"]
        if i.startswith("saving-throw-"): sv[i[13:]] = p["value"]
        elif i.startswith("skill-"): sk[p["proficiency"]["name"].replace("Skill: ", "")] = p["value"]
    ac = m["armor_class"][0]
    o = {"i": m["index"], "n": m["name"], "s": m["size"], "t": m["type"], "al": m["alignment"], "ac": ac["value"],
         "hp": m["hit_points"], "hd": m["hit_points_roll"].replace(" ", ""), "sp": ", ".join(f"{k} {v}" if k != "walk" else v for k, v in m["speed"].items() if v is not True) + (" (hover)" if m["speed"].get("hover") else ""),
         "ab": [m[a] for a in AB], "cr": m["challenge_rating"], "xp": m["xp"], "pb": m["proficiency_bonus"],
         "se": ", ".join(f"{k.replace('_', ' ')} {v}" for k, v in m["senses"].items()), "la": m["languages"],
         "tr": acts(m.get("special_abilities")), "ax": acts(m.get("actions"))}
    if sv: o["sv"] = sv
    if sk: o["sk"] = sk
    for k, f in (("dr", "damage_resistances"), ("di", "damage_immunities"), ("dv", "damage_vulnerabilities")):
        if m[f]: o[k] = ", ".join(m[f])
    if m["condition_immunities"]: o["ci"] = ", ".join(c["name"] for c in m["condition_immunities"])
    if m.get("bonus_actions"): o["ba"] = acts(m["bonus_actions"])
    if m.get("reactions"): o["re"] = acts(m["reactions"])
    if m.get("legendary_actions"): o["le"] = acts(m["legendary_actions"])
    if m.get("gear"): o["ge"] = m["gear"]
    mons.append(o)

spells = []
for s in raw["Spells"]:
    o = {"i": s["index"], "n": s["name"], "l": s["level"], "sc": s["school"]["name"], "c": [c["name"] for c in s["classes"]], "t": s["casting_time"],
         "r": s["range"], "co": ", ".join(s["components"]) + (f" ({s['material']})" if s.get("material") else ""), "du": s["duration"], "d": fix(s["description"])}
    if s["ritual"]: o["ri"] = 1
    if s["concentration"]: o["cn"] = 1
    if s.get("higher_level"): o["hl"] = fix(s["higher_level"])
    if s.get("attack_type"): o["at"] = 1
    dm = s.get("damage")
    if dm and dm.get("damage_at_slot_level"): o["dmg"] = [list(dm["damage_at_slot_level"].values())[0], (dm.get("damage_type") or {}).get("name", "")]
    sv = re.search(r"(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw", s["description"])
    if sv: o["sv"] = sv.group(1)[:3].upper()
    spells.append(o)

classes = []
for c in raw["Classes"]:
    lv = sorted((l for l in raw["Levels"] if l["class"]["index"] == c["index"] and not l.get("subclass")), key=lambda l: l["level"])
    levels = []
    for l in lv:
        sp = l.get("spellcasting") or {}
        levels.append({"slots": [sp.get(f"spell_slots_level_{i}", 0) for i in range(1, 10)] if sp else [], "ca": sp.get("cantrips_known", 0), "pr": sp.get("prepared_spells", 0), "x": l.get("class_specific") or {}})
    pc = next((p for p in c["proficiency_choices"] if "skill" in json.dumps(p)), None)
    classes.append({"i": c["index"], "n": c["name"], "hd": c["hit_die"], "sv": [s["index"] for s in c["saving_throws"]], "pa": c["primary_ability"]["desc"],
        "sk": [pc["choose"], [o["item"]["name"].replace("Skill: ", "") for o in pc["from"].get("options", []) if o.get("item")]] if pc else [0, []],
        "pf": [p["name"] for p in c["proficiencies"] if not p["name"].startswith("Saving")], "ca": (c.get("spellcasting") or {}).get("spellcasting_ability", {}).get("index", ""),
        "eq": (c.get("starting_equipment_options") or [{}])[0].get("desc", ""), "lv": levels,
        "ft": sorted(({"n": f["name"], "l": int(f["level"]["index"].rsplit("-", 1)[1]), "d": fix(f["description"])} for f in raw["Features"] if f["class"]["index"] == c["index"]), key=lambda f: f["l"]),
        "su": [{"n": s["name"], "d": fix(s["description"]), "ft": [{"n": f["name"], "l": f["level"], "d": fix(f["description"])} for f in s["features"]]} for s in raw["Subclasses"] if s["class"]["index"] == c["index"]]})

tr = {t["index"]: {"n": t["name"], "d": fix(t["description"])} for t in raw["Traits"]}
species = [{"n": s["name"], "sz": s.get("size") or "Medium or Small", "sp": s["speed"], "tr": [tr[t["index"]] for t in s["traits"] if t["index"] in tr],
            "sub": [{"n": x["name"], "tr": [{**tr[t["index"]], "l": t.get("level", 1)} for t in x["traits"] if t["index"] in tr]} for x in raw["Subspecies"] if x["species"]["index"] == s["index"]]} for s in raw["Species"]]
# one feature's name came with its whole first paragraph
for c in classes:
    for f in c["ft"] + [f for x in c["su"] for f in x["ft"]]:
        if f["n"].startswith("Circle of the Land Spells "): f["n"], f["d"] = f["n"][:25], f["n"][26:] + "\n" + f["d"]
backs = [{"n": b["name"], "ab": [a["index"] for a in b["ability_scores"]], "ft": b["feat"]["name"], "pf": [p["name"] for p in b["proficiencies"]], "eq": b["equipment_options"][0]["desc"]} for b in raw["Backgrounds"]]
feats = [{"n": f["name"], "t": f["type"], "d": fix(f["description"])} for f in raw["Feats"]]

equip = []
for e in raw["Equipment"]:
    cats = [c["index"] for c in e["equipment_categories"]]
    k = "weapon" if "weapons" in cats else "armor" if "armor" in cats else "tool" if "tools" in cats else "gear"
    o = {"n": e["name"], "k": k, "w": e.get("weight") or 0, "c": f"{e['cost']['quantity']} {e['cost']['unit']}"}
    if e.get("description"): o["d"] = fix(e["description"])
    if k == "weapon" and e.get("damage"):
        o.update(dm=e["damage"]["damage_dice"], dt=e["damage"]["damage_type"]["name"], pr=[p["name"] for p in e.get("properties", [])], ma=(e.get("mastery") or {}).get("name", ""), mt="martial" if "martial-weapons" in cats else "simple", rg=1 if "ranged-weapons" in cats else 0)
        if e.get("two_handed_damage"): o["d2"] = e["two_handed_damage"]["damage_dice"]
        r = e.get("throw_range") or (e.get("range") if "ranged-weapons" in cats else None)
        if r: o["r"] = f"{r['normal']}/{r['long']}" if r.get("long") else str(r["normal"])
    if k == "armor":
        a = e["armor_class"]
        o.update(ac=a["base"], dx=(a.get("max_bonus") or 99) if a["dex_bonus"] else 0, sh=1 if "shields" in cats else 0, st=e["str_minimum"], sd=1 if e["stealth_disadvantage"] else 0, ak="heavy" if "heavy-armor" in cats else "medium" if "medium-armor" in cats else "light" if "light-armor" in cats else "shield")
    if e.get("contents"): o["d"] = "Contains: " + ", ".join(f"{c['quantity']} × {c['item']['name']}" if c["quantity"] > 1 else c["item"]["name"] for c in e["contents"])
    equip.append(o)
magic = [{"n": x["name"], "ra": x["rarity"]["name"], "a": 1 if x["attunement"] else 0, "d": fix(x["desc"])} for x in raw["Magic-Items"] if not x.get("variant")]

rules = {"conditions": [{"i": c["index"], "n": c["name"], "d": fix(c["description"])} for c in raw["Conditions"]],
         "skills": [{"n": s["name"], "a": s["ability_score"]["index"], "d": fix(s["description"])} for s in raw["Skills"]],
         "mastery": [{"n": m["name"], "d": fix(m["description"])} for m in raw["Weapon-Mastery-Properties"]],
         "props": [{"n": p["name"], "d": fix(p.get("description", ""))} for p in raw["Weapon-Properties"]]}
os.makedirs(out, exist_ok=True)
for name, d in (("monsters", mons), ("spells", spells), ("heroes", {"classes": classes, "species": species, "backgrounds": backs, "feats": feats}), ("items", {"equip": equip, "magic": magic}), ("rules", rules)):
    if isinstance(d, list): d.sort(key=lambda x: x["n"])
    p = os.path.join(out, name + ".json")
    json.dump(d, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(name, os.path.getsize(p) // 1024, "KB")
