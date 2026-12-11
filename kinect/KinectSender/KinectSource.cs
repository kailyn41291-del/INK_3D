// 真的 Kinect v2（需要 Kinect for Windows SDK 2.0）。編譯.bat 找到 SDK 才會編進來。
#if KINECT
using System;
using System.Collections.Generic;
using System.Threading;
using Microsoft.Kinect;

namespace KinectSender
{
    public static class KinectSource
    {
        static Body[] bodies;
        static bool lastAvailable;

        public static void Run()
        {
            var sensor = KinectSensor.GetDefault();
            if (sensor == null)
            {
                Console.WriteLine("找不到 Kinect 驅動（Kinect SDK 2.0 有裝好嗎？）");
                Console.WriteLine("按 Enter 結束"); Console.ReadLine();
                return;
            }
            sensor.IsAvailableChanged += (s, e) =>
            {
                if (e.IsAvailable == lastAvailable) return;
                lastAvailable = e.IsAvailable;
                Console.WriteLine(DateTime.Now.ToString("HH:mm:ss") + (e.IsAvailable
                    ? "　Kinect 已連上"
                    : "　Kinect 沒連上（檢查 USB 3.0 線和電源；會自己重連）"));
                if (!e.IsAvailable) Program.Send(new List<BodyData>());
            };
            var reader = sensor.BodyFrameSource.OpenReader();
            reader.FrameArrived += OnFrame;
            sensor.Open();
            Console.WriteLine("等 Kinect 中… 關掉視窗就結束。");
            while (true) Thread.Sleep(1000);
        }

        static void OnFrame(object sender, BodyFrameArrivedEventArgs e)
        {
            using (var frame = e.FrameReference.AcquireFrame())
            {
                if (frame == null) return;
                if (bodies == null) bodies = new Body[frame.BodyCount];
                frame.GetAndRefreshBodyData(bodies);
            }
            var list = new List<BodyData>();
            foreach (var body in bodies)
            {
                if (body == null || !body.IsTracked) continue;
                var b = new BodyData
                {
                    Id = body.TrackingId,
                    HandLeft = Program.HandWord(body.HandLeftState.ToString()),
                    HandRight = Program.HandWord(body.HandRightState.ToString()),
                };
                foreach (var kv in body.Joints)
                {
                    if (kv.Value.TrackingState == TrackingState.NotTracked) continue;
                    var p = kv.Value.Position;   // Camera Space，公尺
                    b.Joints[kv.Key.ToString()] = new double[] { p.X, p.Y, p.Z };
                }
                list.Add(b);
            }
            Program.Send(list);
        }
    }
}
#endif
