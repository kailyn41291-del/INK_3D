// 最小的 WebSocket 伺服器：只送文字，不收資料。用 TcpListener 自己做握手，不用系統管理員權限。
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace KinectSender
{
    public class WsServer
    {
        const string GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
        readonly int port;
        TcpListener listener;
        readonly List<Client> clients = new List<Client>();
        readonly object gate = new object();

        class Client { public TcpClient Tcp; public NetworkStream Stream; public string Name; }

        public WsServer(int port) { this.port = port; }

        public int ClientCount { get { lock (gate) return clients.Count; } }

        public void Start()
        {
            listener = new TcpListener(IPAddress.Any, port);   // 同一個網路的 Mac mini 也連得到
            listener.Start();
            new Thread(AcceptLoop) { IsBackground = true }.Start();
        }

        void AcceptLoop()
        {
            while (true)
            {
                TcpClient tcp;
                try { tcp = listener.AcceptTcpClient(); } catch { continue; }
                var t = tcp;
                ThreadPool.QueueUserWorkItem(_ => Handshake(t));
            }
        }

        void Handshake(TcpClient tcp)
        {
            try
            {
                tcp.NoDelay = true;
                var s = tcp.GetStream();
                s.ReadTimeout = 3000;
                var buf = new byte[8192];
                int n = 0;
                string head = "";
                while (!head.Contains("\r\n\r\n"))
                {
                    int r = s.Read(buf, n, buf.Length - n);
                    if (r <= 0) { tcp.Close(); return; }
                    n += r;
                    head = Encoding.ASCII.GetString(buf, 0, n);
                    if (n >= buf.Length) { tcp.Close(); return; }
                }
                string key = null;
                foreach (var line in head.Split(new[] { "\r\n" }, StringSplitOptions.None))
                    if (line.StartsWith("Sec-WebSocket-Key:", StringComparison.OrdinalIgnoreCase))
                        key = line.Substring(line.IndexOf(':') + 1).Trim();
                if (key == null)
                {
                    // 一般瀏覽器打開 http://IP:9980 → 顯示狀態，方便確認網路通不通
                    var body = Encoding.UTF8.GetBytes("書法3D展 Kinect 送出端運作中。場景請用 ws:// 連這個位址。");
                    var hdr = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n");
                    s.Write(hdr, 0, hdr.Length); s.Write(body, 0, body.Length);
                    tcp.Close();
                    return;
                }
                string accept;
                using (var sha = SHA1.Create())
                    accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + GUID)));
                var resp = Encoding.ASCII.GetBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
                s.Write(resp, 0, resp.Length);
                s.WriteTimeout = 500;   // 卡住的連線不要拖累別人
                var c = new Client { Tcp = tcp, Stream = s, Name = tcp.Client.RemoteEndPoint.ToString() };
                lock (gate) clients.Add(c);
                Console.WriteLine(DateTime.Now.ToString("HH:mm:ss") + "　網頁連上：" + c.Name);
                new Thread(() => DrainLoop(c)) { IsBackground = true }.Start();
            }
            catch { try { tcp.Close(); } catch { } }
        }

        // 讀掉網頁送來的東西（只有關閉或 ping），讀不到就當斷線
        void DrainLoop(Client c)
        {
            var buf = new byte[1024];
            try
            {
                c.Stream.ReadTimeout = Timeout.Infinite;
                while (c.Stream.Read(buf, 0, buf.Length) > 0) { }
            }
            catch { }
            Drop(c);
        }

        void Drop(Client c)
        {
            bool removed;
            lock (gate) removed = clients.Remove(c);
            try { c.Tcp.Close(); } catch { }
            if (removed) Console.WriteLine(DateTime.Now.ToString("HH:mm:ss") + "　網頁斷線：" + c.Name);
        }

        public void Broadcast(string text)
        {
            byte[] payload = Encoding.UTF8.GetBytes(text);
            byte[] frame;
            int len = payload.Length;
            if (len < 126)
            {
                frame = new byte[2 + len]; frame[1] = (byte)len;
                Buffer.BlockCopy(payload, 0, frame, 2, len);
            }
            else if (len < 65536)
            {
                frame = new byte[4 + len]; frame[1] = 126;
                frame[2] = (byte)(len >> 8); frame[3] = (byte)len;
                Buffer.BlockCopy(payload, 0, frame, 4, len);
            }
            else
            {
                frame = new byte[10 + len]; frame[1] = 127;
                for (int i = 0; i < 8; i++) frame[9 - i] = (byte)((long)len >> (8 * i));
                Buffer.BlockCopy(payload, 0, frame, 10, len);
            }
            frame[0] = 0x81;   // FIN + 文字
            Client[] snap;
            lock (gate) snap = clients.ToArray();
            foreach (var c in snap)
            {
                try { c.Stream.Write(frame, 0, frame.Length); }
                catch (Exception) { Drop(c); }
            }
        }
    }
}
