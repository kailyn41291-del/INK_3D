"""把 TouchDesigner Kinect CHOP 的頻道轉成 3D 場景要的 JSON（格式見 ../Kinect協定.md）。

TouchDesigner 的 Execute DAT 和 fake_kinect.py 共用這一份，所以假資料測過，真的接上也是同一套轉法。

Kinect CHOP 的頻道名稱官方文件沒寫清楚，這裡盡量都認得：
    p1/hand_l:tx   p1/hand_left:tx   p1/handleft:tx   p1_hand_l_tx ...
手的開合也認幾種：
    p1/hand_l:state（數字，Kinect SDK 的 HandState：0 不明 1 沒追到 2 張開 3 握拳 4 剪刀手）
    p1/hand_l:closed / grip / fist / open / lasso（0 或 1）
"""
import re

# 左右成對的關節：名稱開頭 → Kinect SDK 的名字（不含 Left/Right）
SIDED = {
    'shoulder': 'Shoulder', 'elbow': 'Elbow', 'wrist': 'Wrist', 'hand': 'Hand',
    'hip': 'Hip', 'knee': 'Knee', 'ankle': 'Ankle', 'foot': 'Foot',
    'handtip': 'HandTip', 'thumb': 'Thumb',
}
# 中間的關節（含 Kinect v1 的舊名字）
CENTER = {
    'spinebase': 'SpineBase', 'hipcenter': 'SpineBase', 'pelvis': 'SpineBase',
    'spinemid': 'SpineMid', 'spine': 'SpineMid',
    'spineshoulder': 'SpineShoulder', 'shouldercenter': 'SpineShoulder', 'neck': 'Neck', 'head': 'Head',
}
AXES = {'tx': 0, 'ty': 1, 'tz': 2}
HAND_ENUM = {0: 'unknown', 1: 'notTracked', 2: 'open', 3: 'closed', 4: 'lasso'}

_PLAYER = re.compile(r'^p(\d+)[/_:]?(.*)$', re.I)


def _joint(token):
    """'hand_l' / 'handleft' / 'Hand_Left' → 'HandLeft'；認不得回 None。"""
    t = re.sub(r'[^a-z]', '', token.lower())
    if t in CENTER:
        return CENTER[t]
    for suf, side in (('left', 'Left'), ('right', 'Right'), ('l', 'Left'), ('r', 'Right')):
        if t.endswith(suf) and t[:-len(suf)] in SIDED:
            return SIDED[t[:-len(suf)]] + side
    return None


def _hand_side(rest):
    """'hand_l:state' → ('Left', 'state')；不是手的頻道回 None。"""
    t = re.sub(r'[^a-z]', '', rest.lower())
    for pre, side in (('handleft', 'Left'), ('handright', 'Right'), ('handl', 'Left'), ('handr', 'Right')):
        if t.startswith(pre):
            return side, t[len(pre):]
    return None


def parse(chans):
    """chans：{頻道名: 數值}。回傳 {玩家編號: {'joints':{}, 'hand':{}, 'id':?, 'tracked':?}} 和對應紀錄。"""
    players, used = {}, {}
    for name, val in chans.items():
        m = _PLAYER.match(name)
        if not m:
            continue
        pi, rest = int(m.group(1)), m.group(2)
        p = players.setdefault(pi, {'joints': {}, 'hand': {}, 'id': None, 'tracked': None})
        low = re.sub(r'[^a-z]', '', rest.lower())
        if low in ('id', 'trackingid', 'bodyid', 'skeletonid'):
            p['id'] = val; used[name] = 'id'; continue
        if low in ('tracked', 'istracked'):
            p['tracked'] = val; used[name] = 'tracked'; continue
        # 位置：最後的 tx / ty / tz
        am = re.match(r'^(.*?)[:_./]?(tx|ty|tz)$', rest, re.I)
        if am:
            j = _joint(am.group(1))
            if j:
                p['joints'].setdefault(j, [0.0, 0.0, 0.0])[AXES[am.group(2).lower()]] = float(val)
                used[name] = f'{j}.{am.group(2).lower()[1]}'
            continue
        hs = _hand_side(rest)
        if hs:
            side, what = hs
            h = p['hand'].setdefault(side, {})
            if what in ('state', 'handstate'):
                h['state'] = HAND_ENUM.get(int(round(val)), 'unknown'); used[name] = f'手{side} 狀態'
            else:
                for key, word in (('closed', 'closed'), ('grip', 'closed'), ('fist', 'closed'),
                                  ('lasso', 'lasso'), ('open', 'open')):
                    if key in what:
                        h.setdefault('flags', {})[word] = max(h.get('flags', {}).get(word, 0), float(val))
                        used[name] = f'手{side} {word}'
                        break
    return players, used


def _hand_state(h):
    if not h:
        return 'unknown'
    if 'state' in h:
        return h['state']
    f = h.get('flags', {})
    for word in ('closed', 'lasso', 'open'):
        if f.get(word, 0) > 0.5:
            return word
    return 'open' if f else 'unknown'


def frame_from_channels(chans, flip_x=False, digits=3):
    """轉成 {"bodies":[...]}。沒追到的人（tracked=0 或 SpineBase 全是 0）不送。"""
    players, _ = parse(chans)
    bodies = []
    for pi in sorted(players):
        p = players[pi]
        J = p['joints']
        sb = J.get('SpineBase')
        if not sb or (p['tracked'] is not None and p['tracked'] < 0.5):
            continue
        if abs(sb[0]) + abs(sb[1]) + abs(sb[2]) < 1e-6:
            continue
        joints = {}
        for k, (x, y, z) in J.items():
            if flip_x:
                x = -x
            joints[k] = [round(x, digits), round(y, digits), round(z, digits)]
        hl, hr = _hand_state(p['hand'].get('Left')), _hand_state(p['hand'].get('Right'))
        if flip_x:  # 左右鏡像時，左右手也對調
            hl, hr = hr, hl
            joints = {_swap(k): v for k, v in joints.items()}
        bid = p['id']
        bodies.append({
            'id': int(bid) if bid not in (None, 0) else pi,
            'handLeft': hl, 'handRight': hr,
            'joints': joints,
        })
    return {'bodies': bodies}


def _swap(name):
    if name.endswith('Left'):
        return name[:-4] + 'Right'
    if name.endswith('Right'):
        return name[:-5] + 'Left'
    return name


NEEDED = ['SpineBase', 'SpineMid', 'Head', 'ShoulderLeft', 'ShoulderRight', 'HandLeft', 'HandRight',
          'KneeLeft', 'KneeRight', 'AnkleLeft', 'AnkleRight']


def describe(chans):
    """給人看的對應報告：哪些頻道認成什麼、缺什麼。第一次有人站進來時印在 Textport。"""
    players, used = parse(chans)
    lines = [f'Kinect CHOP 共 {len(chans)} 個頻道，認得 {len(used)} 個']
    unused = [n for n in chans if n not in used]
    for pi in sorted(players):
        p = players[pi]
        miss = [j for j in NEEDED if j not in p['joints']]
        lines.append(f'  玩家 p{pi}：關節 {len(p["joints"])} 個'
                     + (f'，缺 {", ".join(miss)}' if miss else '，場景要的都有')
                     + f'；手：左 {_hand_state(p["hand"].get("Left"))}、右 {_hand_state(p["hand"].get("Right"))}'
                     + ('' if p['hand'] else '（找不到手的開合頻道！握拳寫字會不能用）'))
    if unused:
        lines.append('  沒用到的頻道（前 30 個）：' + ', '.join(unused[:30]))
    return '\n'.join(lines)
