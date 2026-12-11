"""kinect_core 的測試：python test_core.py（全部通過會印「全部通過」）"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kinect_core import frame_from_channels, _joint

# 各種可能的頻道命名都要認得
for tok, want in [('hand_l', 'HandLeft'), ('hand_left', 'HandLeft'), ('HandLeft', 'HandLeft'), ('handr', 'HandRight'),
                  ('spine_base', 'SpineBase'), ('hip_center', 'SpineBase'), ('spine_shoulder', 'SpineShoulder'),
                  ('shoulder_center', 'SpineShoulder'), ('head', 'Head'), ('knee_r', 'KneeRight'),
                  ('hand_tip_l', 'HandTipLeft'), ('foot_right', 'FootRight'), ('spine', 'SpineMid'), ('blah', None)]:
    assert _joint(tok) == want, (tok, _joint(tok), want)


def body(names, hand):
    ch = {}
    for j, (x, y, z) in {'spine_base': (0.1, -0.3, 2.5), 'hand_l': (-0.3, 0.1, 2.2), 'knee_r': (0.1, -0.7, 2.4)}.items():
        for ax, v in zip('xyz', (x, y, z)):
            ch[names(j, ax)] = v
    ch.update(hand)
    return ch


styles = [
    lambda j, a: f'p1/{j}:t{a}',
    lambda j, a: f'p1/{j.replace("_l", "_left").replace("_r", "_right")}:t{a}',
    lambda j, a: f'p1_{j}_t{a}',
    lambda j, a: f'p1/{j.replace("_", "")}:t{a}',
]
hands = [{'p1/hand_r:state': 3, 'p1/hand_l:state': 2},
         {'p1/hand_r_closed': 1, 'p1/hand_l_closed': 0, 'p1/hand_l_open': 1},
         {'p1/hand_r:grip': 1}]
for st in styles:
    for h in hands:
        f = frame_from_channels(body(st, h))
        b = f['bodies'][0]
        assert b['joints']['SpineBase'] == [0.1, -0.3, 2.5], (st('x', 'x'), b)
        assert b['joints']['HandLeft'] == [-0.3, 0.1, 2.2]
        assert 'KneeRight' in b['joints']
        assert b['handRight'] == 'closed', (h, b)

# 沒追到的人不送
assert frame_from_channels({'p1/spine_base:tx': 0, 'p1/spine_base:ty': 0, 'p1/spine_base:tz': 0}) == {'bodies': []}
assert frame_from_channels({'p1/tracked': 0, 'p1/spine_base:tx': 1, 'p1/spine_base:ty': 0, 'p1/spine_base:tz': 2}) == {'bodies': []}
assert frame_from_channels({}) == {'bodies': []}

# 左右鏡像：x 變號、左右對調、手勢也對調
f = frame_from_channels(body(styles[0], hands[0]), flip_x=True)['bodies'][0]
assert f['joints']['HandRight'] == [0.3, 0.1, 2.2] and 'HandLeft' not in f['joints']
assert f['handLeft'] == 'closed' and f['handRight'] == 'open'

# 兩個人
two = body(styles[0], hands[0])
two.update({k.replace('p1', 'p2'): v + 1 for k, v in two.items()})
two['p1/id'], two['p2/id'] = 111, 222
ids = [b['id'] for b in frame_from_channels(two)['bodies']]
assert ids == [111, 222], ids

print('全部通過')
