# Builds a small synthetic scene export in out/anim-fixture/ in the osv-anim format (tools/osv-anim/FORMAT.md), so the
# scene preview (view/dev/anim.html?data=/anim-fixture/) can be developed without game data.
# Scenes: a looping scene with two speeds, a transition scene, two more looping scenes (bench, bed) and an isolated
# one with an undecodable clip. A few bones swing with sine waves.
# usage: python tools/anim-fixture.py
import json
import math
import os
import struct

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "out", "anim-fixture")
FPS = 30.0

# (name, parent, local offset x y z), Skyrim units, Z up
BONES = [
    ("NPC Root [Root]", -1, (0, 0, 0)),
    ("NPC COM [COM ]", 0, (0, 0, 68)),
    ("NPC Pelvis [Pelv]", 1, (0, 0, 0)),
    ("NPC Spine [Spn0]", 2, (0, 0, 6)),
    ("NPC Spine1 [Spn1]", 3, (0, 0, 14)),
    ("NPC Spine2 [Spn2]", 4, (0, 0, 14)),
    ("NPC Neck [Neck]", 5, (0, 0, 16)),
    ("NPC Head [Head]", 6, (0, 0, 10)),
    ("NPC L Clavicle [LClv]", 5, (-4, 0, 10)),
    ("NPC L UpperArm [LUar]", 8, (-12, 0, 0)),
    ("NPC L Forearm [LLar]", 9, (-26, 0, 0)),
    ("NPC L Hand [LHnd]", 10, (-24, 0, 0)),
    ("NPC R Clavicle [RClv]", 5, (4, 0, 10)),
    ("NPC R UpperArm [RUar]", 12, (12, 0, 0)),
    ("NPC R Forearm [RLar]", 13, (26, 0, 0)),
    ("NPC R Hand [RHnd]", 14, (24, 0, 0)),
    ("NPC L Thigh [LThg]", 2, (-9, 0, -4)),
    ("NPC L Calf [LClf]", 16, (0, 0, -38)),
    ("NPC L Foot [Lft ]", 17, (0, 0, -38)),
    ("NPC R Thigh [RThg]", 2, (9, 0, -4)),
    ("NPC R Calf [RClf]", 19, (0, 0, -38)),
    ("NPC R Foot [Rft ]", 20, (0, 0, -38)),
    ("NPC L Finger00 [LF00]", 11, (-4, 0, 0)),   # not a body bone: the preview leaves it out
]
IDX = {b[0]: i for i, b in enumerate(BONES)}


def qaxis(ax, ay, az, ang):
    s = math.sin(ang / 2)
    return (ax * s, ay * s, az * s, math.cos(ang / 2))


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def pose(name, offset, actor, ph, amp, mode):
    """local (pos, quat) of a bone at phase ph (radians). mode picks which bones swing."""
    p = list(offset)
    q = (0, 0, 0, 1)
    s = math.sin(ph)
    c = math.cos(ph)
    if name.startswith("NPC Root"):
        p = [-35 if actor == 0 else 35, 0, 0]
        q = qaxis(0, 0, 1, math.pi / 2 if actor == 0 else -math.pi / 2)   # face each other
    elif "COM" in name:
        p[2] += 3 * amp * s * s - (22 if mode == "sit" else 0) + (-52 if mode == "lie" else 0)
        if mode == "lie":
            q = qaxis(1, 0, 0, -math.pi / 2)
    elif "Spine1" in name:
        q = qaxis(1, 0, 0, 0.12 * amp * s + (0.2 if mode == "sit" else 0))
    elif "Head" in name:
        q = qaxis(0, 0, 1, 0.5 * amp * s)
    elif "UpperArm" in name:
        side = -1 if " L " in name else 1
        q = qaxis(0, 1, 0, side * (0.9 + 0.5 * amp * c) + (0 if mode != "wave" else side * 0.9 * s))
        q = qmul(q, qaxis(1, 0, 0, -0.3 if mode == "sit" else 0))
    elif "Forearm" in name:
        q = qaxis(0, 0, 1, (-1 if " L " in name else 1) * (0.3 + 0.3 * amp * s))
    elif "Thigh" in name:
        side = -1 if " L " in name else 1
        q = qaxis(1, 0, 0, (-1.35 if mode == "sit" else 0.35 * amp * s * -side))
    elif "Calf" in name:
        q = qaxis(1, 0, 0, (1.3 if mode == "sit" else 0.2 * amp * (1 + c)))
    return p, q


def write_clip(path, frames, actor, amp, mode, once):
    tracks = []
    for bi, (name, parent, off) in enumerate(BONES):
        data = []
        for k in range(frames):
            ph = 2 * math.pi * k / ((frames - 1) if once else frames)
            p, q = pose(name, off, actor, ph, amp, mode)
            data += [p[0], p[1], p[2], q[0], q[1], q[2], q[3]]
        tracks.append((bi, data))
    with open(path, "wb") as f:
        f.write(struct.pack("<IIIfI", 0x4156534F, 1, frames, FPS, len(tracks)))
        for bi, data in tracks:
            f.write(struct.pack("<HH", bi, 0))
            f.write(struct.pack("<%df" % len(data), *data))


def main():
    os.makedirs(os.path.join(OUT, "clips"), exist_ok=True)
    # id: (name, length, mode, destination, furniture, speeds [(playbackSpeed, amp)], navigations, problems)
    defs = {
        "fx_stand": ("Standing Pair", 4.0, "stand", None, None, [(1.0, 1.0), (1.5, 1.8)],
                     [("fx_to_sit", "$fx_nav_sit", 0), ("fx_stand_b", "Variation", 1)], []),
        "fx_to_sit": ("Standing to Sitting", 1.5, "sit", "fx_sit", None, [(1.0, 1.0)], [], []),
        "fx_sit": ("Seated Pair", 3.0, "sit", None, "bench", [(1.0, 0.6)],
                   [("fx_stand", "$fx_nav_up", 0), ("fx_lie", "Lie down", 1)], []),
        "fx_lie": ("Reclining Pair", 3.0, "lie", None, "bed", [(1.0, 0.5)], [("fx_stand", "$fx_nav_up", 0)], []),
        "fx_stand_b": ("Standing Pair, wave", 2.0, "wave", None, None, [(1.0, 1.0)], [("fx_stand", "$fx_nav_back", 0)], []),
        "fx_isolated": ("Isolated Scene", 2.0, "stand", None, "table", [(1.0, 1.0)], [],
                        ["actor 1: clip could not be decoded (fixture: simulated unsupported compression)",
                         "3 tracks dropped (bones not in the skeleton)"]),
    }
    scenes = {}
    for sid, (name, length, mode, dest, furn, speeds, navs, problems) in defs.items():
        once = dest is not None
        frames = int(round(length * FPS))
        sp = []
        for si, (pbs, amp) in enumerate(speeds):
            clips = []
            for actor in range(2):
                rel = "clips/%s_s%d_%d.bin" % (sid, si, actor)
                if sid == "fx_isolated" and actor == 1:
                    clips.append(None)
                    continue
                write_clip(os.path.join(OUT, rel), frames, actor, amp * (1 if actor == 0 else 0.7), mode, once)
                clips.append(rel)
            sp.append({"animation": "%s_s%d" % (sid, si), "playbackSpeed": pbs, "clips": clips})
        scenes[sid] = {
            "name": name, "pack": "Fixture Pack", "length": length, "destination": dest, "furniture": furn,
            "actors": [{"intendedSex": "male", "scale": 1.05}, {"intendedSex": "female", "scale": 0.97}],
            "speeds": sp,
            "navigations": [{"destination": d, "description": desc, "priority": pr} for d, desc, pr in navs],
            "problems": problems,
        }
    index = {"version": 1, "generated": "2026-12-03T00:00:00Z",
             "skeleton": {"name": BONES[0][0], "bones": [[b[0], b[1]] for b in BONES]}, "scenes": scenes}
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, indent=1)
    print("wrote", os.path.normpath(OUT), "-", len(scenes), "scenes")


main()
