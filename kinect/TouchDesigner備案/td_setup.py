# 在 TouchDesigner 裡一鍵建好「Kinect v2 → WebSocket 送骨架」的網路。
#
# 用法（只要做一次）：
#   1. 開 TouchDesigner，新專案
#   2. 按 Alt+T 開 Textport，貼上這一行按 Enter：
#        exec(open(r'K:\書法3D展\kinect\td_setup.py', encoding='utf-8').read())
#   3. Ctrl+S 存成 K:\書法3D展\kinect\kinect_sender.toe
#   之後展場開機只要打開 kinect_sender.toe（展場啟動.bat 會自動開）。
#
# 建出來的東西（都在 /project1 裡）：
#   kinect1        Kinect CHOP（Version 2、全身骨架、世界座標＝公尺）
#   kinect_ws      Web Server DAT，連接埠 9980，網頁用 ws://127.0.0.1:9980 連進來
#   kinect_ws_cb   Web Server 的回呼（只記錄誰連進來）
#   kinect_send    Execute DAT：每一格把骨架轉成 JSON 送給所有連線
#   kinect_cfg     設定表：flip_x（左右相反時改成 1）、port
import os, sys

KDIR = globals().get('KINECT_DIR', r'K:\書法3D展\kinect')
PORT = 9980
root = op('/project1')


def _make(optype, name, x, y):
    old = root.op(name)
    if old is not None:
        old.destroy()
    o = root.create(optype, name)
    o.nodeX, o.nodeY = x, y
    return o


def _setpar(o, **kw):
    for k, v in kw.items():
        p = getattr(o.par, k, None)
        if p is None:
            print(f'  ⚠ {o.name} 沒有參數 {k}（TouchDesigner 版本不同？請手動設定）')
            continue
        try:
            p.val = v
        except Exception as e:
            print(f'  ⚠ {o.name}.{k} 設不進去：{e}')


print('── 書法3D展：建立 Kinect 送出網路 ──')

k = _make(kinectCHOP, 'kinect1', 0, 0)
_setpar(k, hwversion='version2', skeleton='full', worldspace=True, maxplayers=6, active=True)

cfg = _make(tableDAT, 'kinect_cfg', 0, -200)
cfg.clear()
cfg.appendRow(['key', 'value', '說明'])
cfg.appendRow(['flip_x', '0', '舉右手時場景以為是左手 → 改成 1'])
cfg.appendRow(['kinect_dir', KDIR, 'kinect_core.py 所在資料夾'])

cb = _make(textDAT, 'kinect_ws_cb', 400, -200)
cb.text = '''# Web Server DAT 回呼：記錄連線，不收資料
def onWebSocketOpen(dat, client, uri):
    print('[Kinect] 網頁連上：', client)

def onWebSocketClose(dat, client):
    print('[Kinect] 網頁斷線：', client)

def onWebSocketReceiveText(dat, client, data):
    pass

def onWebSocketReceiveBinary(dat, client, data):
    pass

def onHTTPRequest(dat, request, response):
    response['statusCode'] = 200
    response['statusReason'] = 'OK'
    response['data'] = '書法3D展 Kinect 送出端：請用 WebSocket 連 ws://這台電腦:%d' % dat.par.port.eval()
    return response

def onServerStart(dat):
    print('[Kinect] WebSocket 伺服器啟動，連接埠', dat.par.port.eval())

def onServerStop(dat):
    print('[Kinect] WebSocket 伺服器停止')
'''

ws = _make(webserverDAT, 'kinect_ws', 400, 0)
_setpar(ws, port=PORT, callbacks=cb.path, active=True)

ex = _make(executeDAT, 'kinect_send', 200, -200)
ex.text = '''# 每一格把 Kinect CHOP 的頻道轉成 JSON 送給所有連上的網頁
import json, sys, importlib

def _core():
    d = op('kinect_cfg')['kinect_dir', 'value'].val
    if d not in sys.path:
        sys.path.insert(0, d)
    import kinect_core
    return kinect_core

core = _core()
_state = {'reported': False, 'empty': 0}

def onStart():
    importlib.reload(core)

def onFrameEnd(frame):
    ws = op('kinect_ws')
    k = op('kinect1')
    conns = ws.webSocketConnections
    chans = {c.name: c.eval() for c in k.chans()}
    flip = op('kinect_cfg')['flip_x', 'value'].val.strip() == '1'
    data = core.frame_from_channels(chans, flip_x=flip)
    # 第一次有人站進來：把頻道對應印出來，方便核對
    if data['bodies'] and not _state['reported']:
        _state['reported'] = True
        print(core.describe(chans))
    if not conns:
        return
    text = json.dumps(data, separators=(',', ':'))
    for c in conns:
        try:
            ws.webSocketSendText(c, text)
        except Exception as e:
            print('[Kinect] 送不出去', c, e)
'''
_setpar(ex, frameend=True, start=True, active=True)

# 頻道對照（沒插 Kinect 時是空的）
try:
    k.cook(force=True)
    names = [c.name for c in k.chans()]
    print(f'Kinect CHOP 目前 {len(names)} 個頻道', names[:20])
    if not names:
        print('  （沒有頻道：Kinect 沒插、Kinect SDK 2.0 沒裝，或還沒人站進畫面）')
except Exception as e:
    print('  ⚠ 讀不到 Kinect CHOP：', e)

print(f'完成。網頁用 ws://127.0.0.1:{PORT} 連；第一次有人站到 Kinect 前，Textport 會印出頻道對應。')
print('記得 Ctrl+S 存成 kinect_sender.toe')
