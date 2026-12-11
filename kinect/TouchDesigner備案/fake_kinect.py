"""假 Kinect：沒有感應器也能測「WebSocket → 3D 場景」這一段。

    python fake_kinect.py            # 在 ws://127.0.0.1:9980 送一個會踏步、轉身、握拳寫字的假人
    python fake_kinect.py 9981       # 換連接埠

先產生跟 TouchDesigner Kinect CHOP 一樣格式的頻道（p1/hand_l:tx ...），
再用 kinect_core.py 轉成 JSON 送出，跟 TouchDesigner 走同一條路。
只用 Python 內建模組，不用另外安裝。
"""
import base64, hashlib, json, math, os, socket, sys, threading, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kinect_core

GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 9980
FPS = 30

# 站好的姿勢（相對 SpineBase，公尺），Kinect 名稱 → TouchDesigner 風格的頻道名稱
BASE = {
    'spine_base': (0, 0, 0), 'spine_mid': (0, 0.3, 0), 'spine_shoulder': (0, 0.55, 0), 'neck': (0, 0.62, 0), 'head': (0, 0.75, 0),
    'shoulder_l': (-0.19, 0.5, 0), 'elbow_l': (-0.24, 0.22, 0), 'wrist_l': (-0.26, 0, 0), 'hand_l': (-0.26, -0.07, 0),
    'shoulder_r': (0.19, 0.5, 0), 'elbow_r': (0.24, 0.22, 0), 'wrist_r': (0.26, 0, 0), 'hand_r': (0.26, -0.07, 0),
    'hip_l': (-0.09, -0.03, 0), 'knee_l': (-0.1, -0.45, 0), 'ankle_l': (-0.1, -0.85, 0.02), 'foot_l': (-0.1, -0.9, -0.08),
    'hip_r': (0.09, -0.03, 0), 'knee_r': (0.1, -0.45, 0), 'ankle_r': (0.1, -0.85, 0.02), 'foot_r': (0.1, -0.9, -0.08),
}


def pose(t):
    """14 秒一輪：0–6 秒原地踏步、6–9 秒向右轉、9–14 秒右手握拳畫圈。"""
    ph = t % 14
    march = 6 > ph
    turn = 30 if 6 <= ph < 9 else 0
    write = ph >= 9
    s = math.sin(t * math.pi * 2 * 0.9)
    lift = {'l': max(0, s) if march else 0, 'r': max(0, -s) if march else 0}
    yr = math.radians(turn); c, sn = math.cos(yr), math.sin(yr)
    root = (0.0, -0.05, 2.5)
    J = {}
    for name, (x, y, z) in BASE.items():
        if any(name.startswith(p) for p in ('shoulder', 'elbow', 'wrist', 'hand')):
            x, z = x * c - z * sn, x * sn + z * c
        side = name[-1]
        if name.startswith('knee'):
            y += 0.28 * lift[side]; z -= 0.28 * lift[side]
        if name.startswith(('ankle', 'foot')):
            y += 0.22 * lift[side]; z -= 0.12 * lift[side]
        J[name] = [x + root[0], y + root[1], z + root[2]]
    if write:  # 右手往前伸、畫圈
        a = (ph - 9) * math.pi * 2 / 2.5
        sh = J['shoulder_r']
        hx, hy, hz = sh[0] + 0.15 + 0.15 * math.cos(a), sh[1] + 0.1 * math.sin(a), sh[2] - 0.4
        J['hand_r'] = [hx, hy, hz]; J['wrist_r'] = [hx, hy - 0.06, hz + 0.02]
        J['elbow_r'] = [(sh[0] + hx) / 2 + 0.05, (sh[1] + hy) / 2 - 0.1, (sh[2] + hz) / 2]
    chans = {'p1/id': 72057594037931101.0, 'p1/tracked': 1.0}
    for name, v in J.items():
        for ax, val in zip(('tx', 'ty', 'tz'), v):
            chans[f'p1/{name}:{ax}'] = val
    chans['p1/hand_l:state'] = 2
    chans['p1/hand_r:state'] = 3 if write else 2
    return chans


clients, lock = set(), threading.Lock()


def handshake(conn):
    data = b''
    while b'\r\n\r\n' not in data:
        chunk = conn.recv(4096)
        if not chunk:
            return False
        data += chunk
    key = None
    for line in data.decode('latin1').split('\r\n'):
        if line.lower().startswith('sec-websocket-key:'):
            key = line.split(':', 1)[1].strip()
    if not key:
        conn.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' + '假 Kinect：請用 WebSocket 連'.encode())
        return False
    acc = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
    conn.sendall(('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                  f'Sec-WebSocket-Accept: {acc}\r\n\r\n').encode())
    return True


def frame(text):
    b = text.encode('utf-8'); n = len(b)
    if n < 126:
        head = bytes([0x81, n])
    elif n < 65536:
        head = bytes([0x81, 126]) + n.to_bytes(2, 'big')
    else:
        head = bytes([0x81, 127]) + n.to_bytes(8, 'big')
    return head + b


def accept_loop(srv):
    while True:
        conn, addr = srv.accept()
        try:
            if handshake(conn):
                with lock:
                    clients.add(conn)
                print('網頁連上：', addr, flush=True)
            else:
                conn.close()
        except OSError:
            conn.close()


def main():
    srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(('127.0.0.1', PORT)); srv.listen(4)
    threading.Thread(target=accept_loop, args=(srv,), daemon=True).start()
    print(f'假 Kinect 在 ws://127.0.0.1:{PORT}，每秒 {FPS} 格。Ctrl+C 結束。', flush=True)
    print(kinect_core.describe(pose(0)), flush=True)
    t0 = time.time()
    while True:
        msg = frame(json.dumps(kinect_core.frame_from_channels(pose(time.time() - t0)), separators=(',', ':')))
        with lock:
            for c in list(clients):
                try:
                    c.sendall(msg)
                except OSError:
                    clients.discard(c); c.close(); print('網頁斷線', flush=True)
        time.sleep(1 / FPS)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
