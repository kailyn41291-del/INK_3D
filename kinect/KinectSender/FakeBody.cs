// 假人：沒有 Kinect 時測試用。14 秒一輪：0–6 秒原地踏步、6–9 秒向右轉、9–14 秒右手握拳畫圈。
using System;
using System.Collections.Generic;

namespace KinectSender
{
    public static class FakeBody
    {
        static readonly string[] Names = {
            "SpineBase", "SpineMid", "SpineShoulder", "Neck", "Head",
            "ShoulderLeft", "ElbowLeft", "WristLeft", "HandLeft",
            "ShoulderRight", "ElbowRight", "WristRight", "HandRight",
            "HipLeft", "KneeLeft", "AnkleLeft", "FootLeft",
            "HipRight", "KneeRight", "AnkleRight", "FootRight" };
        static readonly double[,] Base = {
            {0,0,0},{0,0.3,0},{0,0.55,0},{0,0.62,0},{0,0.75,0},
            {-0.19,0.5,0},{-0.24,0.22,0},{-0.26,0,0},{-0.26,-0.07,0},
            {0.19,0.5,0},{0.24,0.22,0},{0.26,0,0},{0.26,-0.07,0},
            {-0.09,-0.03,0},{-0.1,-0.45,0},{-0.1,-0.85,0.02},{-0.1,-0.9,-0.08},
            {0.09,-0.03,0},{0.1,-0.45,0},{0.1,-0.85,0.02},{0.1,-0.9,-0.08} };

        public static BodyData Pose(double t)
        {
            double ph = t % 14;
            bool march = ph < 6, write = ph >= 9;
            double turn = (ph >= 6 && ph < 9) ? 30 : 0;
            double s = Math.Sin(t * Math.PI * 2 * 0.9);
            double liftL = march ? Math.Max(0, s) : 0, liftR = march ? Math.Max(0, -s) : 0;
            double yr = turn * Math.PI / 180, c = Math.Cos(yr), sn = Math.Sin(yr);
            var b = new BodyData { Id = 72057594037931101UL, HandLeft = "open", HandRight = write ? "closed" : "open" };
            for (int i = 0; i < Names.Length; i++)
            {
                string n = Names[i];
                double x = Base[i, 0], y = Base[i, 1], z = Base[i, 2];
                if (n.StartsWith("Shoulder") || n.StartsWith("Elbow") || n.StartsWith("Wrist") || n.StartsWith("Hand"))
                {
                    double nx = x * c - z * sn, nz = x * sn + z * c; x = nx; z = nz;
                }
                double lift = n.EndsWith("Left") ? liftL : liftR;
                if (n.StartsWith("Knee")) { y += 0.28 * lift; z -= 0.28 * lift; }
                if (n.StartsWith("Ankle") || n.StartsWith("Foot")) { y += 0.22 * lift; z -= 0.12 * lift; }
                b.Joints[n] = new[] { x, y - 0.05, z + 2.5 };
            }
            if (write)
            {
                double a = (ph - 9) * Math.PI * 2 / 2.5;
                var sh = b.Joints["ShoulderRight"];
                double hx = sh[0] + 0.15 + 0.15 * Math.Cos(a), hy = sh[1] + 0.1 * Math.Sin(a), hz = sh[2] - 0.4;
                b.Joints["HandRight"] = new[] { hx, hy, hz };
                b.Joints["WristRight"] = new[] { hx, hy - 0.06, hz + 0.02 };
                b.Joints["ElbowRight"] = new[] { (sh[0] + hx) / 2 + 0.05, (sh[1] + hy) / 2 - 0.1, (sh[2] + hz) / 2 };
            }
            return b;
        }
    }
}
