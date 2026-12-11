// 書法3D展　Kinect 送出端
// Kinect v2 的骨架 → WebSocket（預設連接埠 9980）→ Mac mini 上的 3D 場景
// 格式見 ../../Kinect協定.md
//
//   KinectSender.exe              接 Kinect 送骨架
//   KinectSender.exe --fake       沒有 Kinect 時送一個假人（踏步、轉身、握拳寫字）
//   KinectSender.exe --flip       左右相反時用（舉右手場景卻以為是左手）
//   KinectSender.exe --port 9981  換連接埠
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace KinectSender
{
    public class BodyData
    {
        public ulong Id;
        public string HandLeft = "unknown", HandRight = "unknown";
        public Dictionary<string, double[]> Joints = new Dictionary<string, double[]>();
    }

    public static class Program
    {
        public static bool Flip;
        static WsServer server;
        static int framesSent, lastBodies;

        public static int Main(string[] args)
        {
            try { Console.OutputEncoding = Encoding.UTF8; } catch { }
            int port = 9980;
            bool fake = false;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--fake") fake = true;
                else if (a == "--flip") Flip = true;
                else if (a == "--port" && i + 1 < args.Length) port = int.Parse(args[++i]);
            }
            Console.Title = "書法3D展 Kinect 送出端";
            Console.WriteLine("── 書法3D展　Kinect 送出端 ──");

            server = new WsServer(port);
            try { server.Start(); }
            catch (SocketException e)
            {
                Console.WriteLine("連接埠 " + port + " 開不起來（可能已經開了一個送出端）：" + e.Message);
                Console.WriteLine("按 Enter 結束"); Console.ReadLine();
                return 1;
            }
            Console.WriteLine("Mac mini 的網址請用下面其中一個（同一個網路的那個）：");
            foreach (var ip in LocalIPv4())
                Console.WriteLine("    ws://" + ip[0] + ":" + port + "　（" + ip[1] + "）");
            if (Flip) Console.WriteLine("左右鏡像：開");

            new Thread(StatusLoop) { IsBackground = true }.Start();

#if KINECT
            if (!fake)
            {
                KinectSource.Run();   // 不會回來
                return 0;
            }
#else
            if (!fake)
            {
                Console.WriteLine();
                Console.WriteLine("⚠ 這個版本編譯時沒找到 Kinect SDK 2.0，只能送假人。");
                Console.WriteLine("  裝好 Kinect for Windows SDK 2.0 後，重新雙擊 kinect\\KinectSender\\編譯.bat。");
                Console.WriteLine();
            }
#endif
            Console.WriteLine("送假人中（--fake）。關掉視窗就結束。");
            var clock = System.Diagnostics.Stopwatch.StartNew();
            double next = 0;
            while (true)   // 每秒 30 格（照時鐘排，不會因為 Sleep 不準而變慢）
            {
                Send(new List<BodyData> { FakeBody.Pose(clock.Elapsed.TotalSeconds) });
                next += 1000.0 / 30;
                int wait = (int)(next - clock.Elapsed.TotalMilliseconds);
                if (wait > 0) Thread.Sleep(wait);
            }
        }

        /// 送一格（Kinect 每格呼叫一次）
        public static void Send(List<BodyData> bodies)
        {
            lastBodies = bodies.Count;
            framesSent++;
            if (server.ClientCount == 0) return;
            server.Broadcast(ToJson(bodies));
        }

        static void StatusLoop()
        {
            int prev = 0;
            while (true)
            {
                Thread.Sleep(5000);
                int n = framesSent, fps = (n - prev) / 5; prev = n;
                Console.WriteLine(DateTime.Now.ToString("HH:mm:ss") + "　每秒 " + fps + " 格　畫面裡 " + lastBodies + " 人　連線中的網頁 " + server.ClientCount + " 個");
            }
        }

        public static string ToJson(List<BodyData> bodies)
        {
            var ci = CultureInfo.InvariantCulture;
            var sb = new StringBuilder(4096);
            sb.Append("{\"bodies\":[");
            for (int b = 0; b < bodies.Count; b++)
            {
                var body = bodies[b];
                string hl = body.HandLeft, hr = body.HandRight;
                if (Flip) { string t = hl; hl = hr; hr = t; }
                if (b > 0) sb.Append(',');
                sb.Append("{\"id\":").Append(body.Id.ToString(ci))
                  .Append(",\"handLeft\":\"").Append(hl).Append("\",\"handRight\":\"").Append(hr)
                  .Append("\",\"joints\":{");
                bool first = true;
                foreach (var kv in body.Joints)
                {
                    string name = Flip ? SwapSide(kv.Key) : kv.Key;
                    double x = Flip ? -kv.Value[0] : kv.Value[0];
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append('"').Append(name).Append("\":[")
                      .Append(x.ToString("0.###", ci)).Append(',')
                      .Append(kv.Value[1].ToString("0.###", ci)).Append(',')
                      .Append(kv.Value[2].ToString("0.###", ci)).Append(']');
                }
                sb.Append("}}");
            }
            sb.Append("]}");
            return sb.ToString();
        }

        static string SwapSide(string n)
        {
            if (n.EndsWith("Left")) return n.Substring(0, n.Length - 4) + "Right";
            if (n.EndsWith("Right")) return n.Substring(0, n.Length - 5) + "Left";
            return n;
        }

        /// Kinect SDK 的 HandState → 協定用的字
        public static string HandWord(string sdkName)
        {
            switch (sdkName)
            {
                case "Open": return "open";
                case "Closed": return "closed";
                case "Lasso": return "lasso";
                case "NotTracked": return "notTracked";
                default: return "unknown";
            }
        }

        static IEnumerable<string[]> LocalIPv4()
        {
            var list = new List<string[]>();
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                    if (ua.Address.AddressFamily == AddressFamily.InterNetwork)
                        list.Add(new[] { ua.Address.ToString(), ni.Name });
            }
            if (list.Count == 0) list.Add(new[] { "127.0.0.1", "沒有網路，只有本機" });
            return list;
        }
    }
}
