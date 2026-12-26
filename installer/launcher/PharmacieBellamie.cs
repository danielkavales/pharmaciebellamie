// Lanceur Windows de Pharmacie Bellamie.
// Application graphique (sans fenetre console) : demarre le serveur Node en arriere-plan,
// attend qu'il reponde, puis ouvre le navigateur par defaut.
// Options : --demo (mode formation, port 3002, base data-demo), --stop (arrete l'instance en cours),
//           --no-browser (ne pas ouvrir le navigateur, utilise pour les tests).
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    static string appDir;
    static bool demo;
    static int port;
    static string mutexName;
    static string stopEventName;
    static string logDir;
    static string logFile;

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        appDir = Path.GetDirectoryName(Application.ExecutablePath);

        bool stop = false;
        bool noBrowser = false;
        foreach (string a in args)
        {
            string l = a.ToLowerInvariant();
            if (l == "--demo" || l == "--formation") demo = true;
            if (l == "--stop") stop = true;
            if (l == "--no-browser") noBrowser = true;
        }
        port = demo ? 3002 : 3001;
        // Verrou propre a chaque dossier d'installation : arreter, mettre a jour ou desinstaller
        // une copie (test, autre dossier) n'arrete plus l'application installee ailleurs.
        mutexName = (demo ? "PharmacieBellamieDemo-" : "PharmacieBellamie-") + AppHash(appDir);
        stopEventName = mutexName + "-Stop";
        logDir = Path.Combine(appDir, "logs");
        logFile = Path.Combine(logDir, demo ? "serveur-formation.log" : "serveur.log");

        if (stop) return StopRunning();

        bool createdNew;
        Mutex mutex = new Mutex(true, mutexName, out createdNew);
        if (!createdNew)
        {
            // Une instance tourne deja : ouvrir simplement l'application dans le navigateur.
            if (!noBrowser) OpenBrowser();
            return 0;
        }

        try
        {
            if (IsHealthy())
            {
                if (!noBrowser) OpenBrowser();
                return 0;
            }
            return RunSupervisor(noBrowser);
        }
        finally
        {
            try { mutex.ReleaseMutex(); } catch { }
            try { mutex.Close(); } catch { }
        }
    }

    // Empreinte courte et stable du chemin d'installation (8 caracteres hexadecimaux).
    static string AppHash(string dir)
    {
        string s = dir.TrimEnd('\\', '/').ToLowerInvariant();
        byte[] h;
        using (System.Security.Cryptography.SHA1 sha = System.Security.Cryptography.SHA1.Create())
            h = sha.ComputeHash(Encoding.UTF8.GetBytes(s));
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 4; i++) sb.Append(h[i].ToString("x2"));
        return sb.ToString();
    }

    // Demande l'arret de l'instance en cours et attend la liberation du verrou (max 10 s).
    // Retourne 0 si l'application est arretee (ou ne tournait pas), 1 sinon.
    static int StopRunning()
    {
        try
        {
            EventWaitHandle ev = null;
            try { ev = EventWaitHandle.OpenExisting(stopEventName); }
            catch { ev = null; }
            if (ev != null)
            {
                ev.Set();
                ev.Close();
            }
            for (int i = 0; i < 100; i++)
            {
                try
                {
                    Mutex m = Mutex.OpenExisting(mutexName);
                    m.Close();
                }
                catch
                {
                    return 0;
                }
                Thread.Sleep(100);
            }
            return 1;
        }
        catch
        {
            return 0;
        }
    }

    static int RunSupervisor(bool noBrowser)
    {
        string nodeExe = Path.Combine(appDir, "runtime\\node.exe");
        if (!File.Exists(nodeExe)) nodeExe = "node";
        string tsxCli = Path.Combine(appDir, "node_modules\\tsx\\dist\\cli.mjs");
        if (!File.Exists(tsxCli))
        {
            ShowError("Le dossier d'installation est incomplet.\nReinstallez Pharmacie Bellamie.");
            return 1;
        }

        try { Directory.CreateDirectory(logDir); } catch { }
        RotateLog();

        EventWaitHandle stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, stopEventName);

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = nodeExe;
        psi.Arguments = "\"" + tsxCli + "\" \"server\\index.ts\"";
        psi.WorkingDirectory = appDir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.StandardOutputEncoding = Encoding.UTF8;
        psi.StandardErrorEncoding = Encoding.UTF8;
        psi.EnvironmentVariables["HOST"] = "127.0.0.1";
        psi.EnvironmentVariables["PORT"] = port.ToString(CultureInfo.InvariantCulture);
        // Application locale en HTTP sur 127.0.0.1 : cookies non "secure" pour que la connexion fonctionne.
        psi.EnvironmentVariables["PB_COOKIE_SECURE"] = "0";
        if (demo)
        {
            psi.EnvironmentVariables["PB_DEMO"] = "1";
            psi.EnvironmentVariables["PB_DATA_DIR"] = Path.Combine(appDir, "data-demo");
            psi.EnvironmentVariables.Remove("PB_NO_DEMO");
        }
        else
        {
            psi.EnvironmentVariables["PB_NO_DEMO"] = "1";
            psi.EnvironmentVariables["PB_DATA_DIR"] = Path.Combine(appDir, "data");
            psi.EnvironmentVariables.Remove("PB_DEMO");
        }

        object logLock = new object();
        Process proc = new Process();
        proc.StartInfo = psi;
        proc.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) AppendLog(logLock, e.Data); };
        proc.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) AppendLog(logLock, e.Data); };

        try
        {
            proc.Start();
        }
        catch (Exception ex)
        {
            stopEvent.Close();
            ShowError("Impossible de demarrer le serveur.\n" + ex.Message + "\n\nJournal : " + logFile);
            return 1;
        }
        proc.BeginOutputReadLine();
        proc.BeginErrorReadLine();

        // Attendre que le serveur reponde (premier demarrage : creation de la base, jusqu'a 60 s).
        bool healthy = false;
        DateTime limit = DateTime.UtcNow.AddSeconds(60);
        while (DateTime.UtcNow < limit)
        {
            if (IsHealthy()) { healthy = true; break; }
            if (proc.HasExited) break;
            if (stopEvent.WaitOne(400)) break;
        }

        bool stopRequested = stopEvent.WaitOne(0);
        if (stopRequested)
        {
            if (!proc.HasExited) KillProcess(proc);
            Cleanup(proc, stopEvent);
            return 0;
        }

        if (!healthy && proc.HasExited)
        {
            Cleanup(proc, stopEvent);
            ShowError("Le serveur s'est arrete au demarrage.\nConsultez le journal : " + logFile);
            return 1;
        }

        if (!healthy)
        {
            ShowError("Le serveur n'a pas repondu dans le delai prevu.\nConsultez le journal : " + logFile);
        }
        else if (!noBrowser)
        {
            OpenBrowser();
        }

        // Surveiller le serveur : rester en arriere-plan jusqu'a l'arret demande ou la fin du serveur.
        while (!proc.HasExited)
        {
            if (stopEvent.WaitOne(250))
            {
                if (!proc.HasExited) KillProcess(proc);
                break;
            }
        }
        Cleanup(proc, stopEvent);
        return 0;
    }

    static void Cleanup(Process proc, EventWaitHandle stopEvent)
    {
        try { proc.WaitForExit(3000); } catch { }
        try { proc.Close(); } catch { }
        try { stopEvent.Close(); } catch { }
    }

    static void KillProcess(Process proc)
    {
        try
        {
            ProcessStartInfo k = new ProcessStartInfo("taskkill", "/PID " + proc.Id.ToString(CultureInfo.InvariantCulture) + " /T /F");
            k.CreateNoWindow = true;
            k.UseShellExecute = false;
            k.WindowStyle = ProcessWindowStyle.Hidden;
            Process kp = Process.Start(k);
            if (kp != null) kp.WaitForExit(5000);
        }
        catch { }
        try { if (!proc.HasExited) proc.Kill(); } catch { }
    }

    static bool IsHealthy()
    {
        try
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
            req.Proxy = null;
            req.Timeout = 1500;
            req.ReadWriteTimeout = 1500;
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            {
                return (int)resp.StatusCode == 200;
            }
        }
        catch
        {
            return false;
        }
    }

    static void OpenBrowser()
    {
        try { Process.Start("http://127.0.0.1:" + port + "/"); }
        catch { }
    }

    static void ShowError(string message)
    {
        try { MessageBox.Show(message, "Pharmacie Bellamie", MessageBoxButtons.OK, MessageBoxIcon.Error); }
        catch { }
    }

    static void RotateLog()
    {
        try
        {
            FileInfo fi = new FileInfo(logFile);
            if (fi.Exists && fi.Length > 5 * 1024 * 1024)
            {
                string old = logFile + ".old";
                if (File.Exists(old)) File.Delete(old);
                File.Move(logFile, old);
            }
        }
        catch { }
    }

    static void AppendLog(object logLock, string line)
    {
        lock (logLock)
        {
            try
            {
                string stamp = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);
                File.AppendAllText(logFile, "[" + stamp + "] " + line + Environment.NewLine, Encoding.UTF8);
            }
            catch { }
        }
    }
}
