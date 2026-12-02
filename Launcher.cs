using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

internal static class Launcher
{
    private const int Port = 47631;
    private const string Address = "http://127.0.0.1:47631/";
    private const string InstanceMarker = "PC Runner local game 1";
    private static readonly string AppDirectory = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
    private static readonly HashSet<string> Assets = new HashSet<string>(StringComparer.Ordinal)
    {
        "/index.html", "/style.css", "/ui.mjs", "/engine.mjs", "/solve-worker.mjs",
        "/solver/planner.mjs", "/solver/chain.mjs", "/solver/solver.mjs", "/solver/save.mjs",
        "/solver/position-index.mjs", "/solver/policy.mjs", "/solver/weights.mjs",
        "/solver/boundary-values.mjs", "/solver/openers.json", "/solver/positions.gz",
        "/solver/research/shapes.json"
    };

    private static int Main(string[] args)
    {
        bool openBrowser = Array.IndexOf(args, "--serve") < 0;
        try
        {
            if (!File.Exists(Path.Combine(AppDirectory, "index.html")))
                throw new FileNotFoundException("Extract the entire ZIP first. Keep the app folder next to PC Runner.exe.");

            TcpListener server = new TcpListener(IPAddress.Loopback, Port);
            server.ExclusiveAddressUse = true;
            try { server.Start(); }
            catch (SocketException)
            {
                if (!AlreadyRunning())
                    throw new IOException("Another program is using port 47631. Close that program, then reopen PC Runner.");
                Console.WriteLine("PC Runner is already open at " + Address);
                if (openBrowser) LaunchBrowser();
                return 0;
            }

            Console.WriteLine("PC Runner");
            Console.WriteLine("Open " + Address + " to play.");
            Console.WriteLine("Keep this window open. Close it or press Ctrl+C to stop.");
            if (openBrowser) LaunchBrowser();
            for (;;)
            {
                TcpClient client = server.AcceptTcpClient();
                ThreadPool.QueueUserWorkItem(Serve, client);
            }
        }
        catch (Exception e)
        {
            Console.Error.WriteLine(e.Message);
            if (openBrowser && !Console.IsInputRedirected)
            {
                Console.WriteLine("Press Enter to close.");
                Console.ReadLine();
            }
            return 1;
        }
    }

    private static bool AlreadyRunning()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(Address + "_instance");
            request.Proxy = null;
            request.Timeout = 1500;
            request.ReadWriteTimeout = 1500;
            request.AllowAutoRedirect = false;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            {
                if (response.ContentLength != InstanceMarker.Length) return false;
                using (StreamReader body = new StreamReader(response.GetResponseStream()))
                    return body.ReadToEnd() == InstanceMarker;
            }
        }
        catch (WebException) { return false; }
        catch (IOException) { return false; }
    }

    private static void LaunchBrowser()
    {
        try { Process.Start(new ProcessStartInfo(Address) { UseShellExecute = true }); }
        catch (Exception) { Console.WriteLine("Open the address above in your browser."); }
    }

    private static string ReadHeaders(NetworkStream stream)
    {
        byte[] buffer = new byte[16384];
        int count = 0;
        while (count < buffer.Length)
        {
            int received = stream.Read(buffer, count, buffer.Length - count);
            if (received == 0) break;
            int end = count + received;
            for (int i = Math.Max(0, count - 3); i + 3 < end; i++)
                if (buffer[i] == 13 && buffer[i+1] == 10 && buffer[i+2] == 13 && buffer[i+3] == 10)
                    return Encoding.ASCII.GetString(buffer, 0, i);
            count = end;
        }
        return null;
    }

    private static void Header(NetworkStream stream, string status, string type, long length)
    {
        string header = "HTTP/1.1 " + status + "\r\nContent-Type: " + type +
            "\r\nContent-Length: " + length + "\r\nConnection: close\r\nCache-Control: no-store" +
            "\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\n\r\n";
        byte[] bytes = Encoding.ASCII.GetBytes(header);
        stream.Write(bytes, 0, bytes.Length);
    }

    private static string Mime(string path)
    {
        switch (Path.GetExtension(path))
        {
            case ".html": return "text/html; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".mjs": return "text/javascript; charset=utf-8";
            case ".json": return "application/json";
            default: return "application/octet-stream";
        }
    }

    private static void Serve(object state)
    {
        using (TcpClient client = (TcpClient)state)
        try
        {
            client.ReceiveTimeout = 5000;
            client.SendTimeout = 30000;
            NetworkStream stream = client.GetStream();
            string headers = ReadHeaders(stream);
            if (headers == null) return;
            string[] lines = headers.Split(new string[] {"\r\n"}, StringSplitOptions.None);
            string[] request = lines[0].Split(' ');
            bool localHost = false;
            foreach (string line in lines)
                if (line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase))
                    localHost = line.Substring(5).Trim() == "127.0.0.1:47631";
            if (!localHost || request.Length != 3)
            {
                Header(stream, "400 Bad Request", "text/plain", 0);
                return;
            }
            bool head = request[0] == "HEAD";
            if (!head && request[0] != "GET")
            {
                Header(stream, "405 Method Not Allowed", "text/plain", 0);
                return;
            }
            string path = request[1].Split('?')[0];
            if (path == "/_instance")
            {
                byte[] bytes = Encoding.ASCII.GetBytes(InstanceMarker);
                Header(stream, "200 OK", "text/plain", bytes.Length);
                if (!head) stream.Write(bytes, 0, bytes.Length);
                return;
            }
            if (path == "/") path = "/index.html";
            if (!Assets.Contains(path))
            {
                Header(stream, "404 Not Found", "text/plain", 0);
                return;
            }
            string file = Path.Combine(AppDirectory, path.Substring(1).Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(file))
            {
                Header(stream, "404 Not Found", "text/plain", 0);
                return;
            }
            using (FileStream asset = File.OpenRead(file))
            {
                Header(stream, "200 OK", Mime(file), asset.Length);
                if (!head) asset.CopyTo(stream);
            }
        }
        catch (IOException) { /* A closed or timed-out browser connection needs no reply. */ }
        catch (SocketException) { }
    }
}
