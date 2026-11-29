using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SiberianKino;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new GameWindow());
    }
}

internal sealed class GameWindow : Form
{
    private const string GameHost = "siberian-kino.example";
    private readonly WebView2 web = new() { Dock = DockStyle.Fill, Visible = false };

    public GameWindow()
    {
        Text = "NOVOSIBIRSK 1:1 / SIBERIAN KINO";
        BackColor = Color.FromArgb(20, 22, 24);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1280, 720);
        MinimumSize = new Size(720, 480);
        Controls.Add(web);
        Shown += async (_, _) => await LoadGame();
    }

    private async Task LoadGame()
    {
        try
        {
            string directory = AppContext.BaseDirectory;
            string content = Path.Combine(directory, "content");
            string entry = File.ReadAllText(Path.Combine(directory, "web-entry.txt")).Trim();
            if (!entry.StartsWith('/') || !entry.EndsWith("/index.html", StringComparison.Ordinal)
                || entry.Split('/').Skip(1).Any(part => part.Length == 0 || part is "." or ".."
                    || part.Any(character => !char.IsAsciiLetterOrDigit(character) && character is not ('-' or '_' or '.')))
                || !File.Exists(Path.Combine(content, entry.TrimStart('/'))))
            {
                throw new InvalidDataException("Файлы игры отсутствуют или архив распакован не полностью.");
            }

            string runtime = Path.Combine(directory, "WebView2Runtime");
            if (!File.Exists(Path.Combine(runtime, "msedgewebview2.exe")))
            {
                throw new FileNotFoundException("В архиве отсутствует среда WebView2. Распакуйте его полностью.");
            }

            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "SiberianKino", "WebView2");
            Directory.CreateDirectory(profile);
            await PrepareRuntimeOnWindows10(runtime);
            var environment = await CoreWebView2Environment.CreateAsync(runtime, profile);
            await web.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;

            var browser = web.CoreWebView2;
            browser.IsMuted = false;
            browser.Settings.AreHostObjectsAllowed = false;
            browser.Settings.IsWebMessageEnabled = false;
            browser.Settings.AreDefaultScriptDialogsEnabled = false;
            browser.Settings.AreDevToolsEnabled = false;
            browser.Settings.AreDefaultContextMenusEnabled = false;
            browser.Settings.IsStatusBarEnabled = false;
            browser.NavigationStarting += (_, args) =>
                args.Cancel = !IsGameUrl(args.Uri) && !IsGameBlob(args.Uri);
            browser.FrameNavigationStarting += (_, args) => args.Cancel = !IsGameUrl(args.Uri);
            browser.NewWindowRequested += (_, args) => args.Handled = true;
            browser.DownloadStarting += (_, args) =>
            {
                if (!IsGameBlob(args.DownloadOperation.Uri)
                    || !string.Equals(args.DownloadOperation.MimeType, "application/json", StringComparison.OrdinalIgnoreCase))
                {
                    args.Cancel = true;
                    return;
                }

                // Enter the modal file dialog after returning from the WebView2 event.
                var deferral = args.GetDeferral();
                BeginInvoke(() =>
                {
                    try { ChooseSaveFile(args); }
                    finally { deferral.Complete(); }
                });
            };
            browser.PermissionRequested += (_, args) =>
            {
                // Only the packaged game origin may play audio. The game starts its graph on input.
                args.State = args.PermissionKind == CoreWebView2PermissionKind.Autoplay && IsGameUrl(args.Uri)
                    ? CoreWebView2PermissionState.Allow
                    : CoreWebView2PermissionState.Deny;
            };
            browser.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            browser.WebResourceRequested += (_, args) =>
            {
                string url = args.Request.Uri;
                if (!IsGameUrl(url) && !IsGameBlob(url)
                    && !url.StartsWith("data:", StringComparison.Ordinal))
                {
                    args.Response = environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
                }
            };
            browser.SetVirtualHostNameToFolderMapping(GameHost, content, CoreWebView2HostResourceAccessKind.Deny);
            browser.NavigationCompleted += (_, args) =>
            {
                if (!args.IsSuccess && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                {
                    ShowStartupError($"Не удалось открыть локальную игру ({args.WebErrorStatus}).");
                }
            };
            web.Visible = true;
            browser.Navigate($"https://{GameHost}{entry}");
        }
        catch (Exception exception)
        {
            if (!IsDisposed) ShowStartupError(exception.Message);
        }
    }

    private static bool IsGameUrl(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out Uri? url) && url.Scheme == Uri.UriSchemeHttps
        && url.IdnHost == GameHost && url.IsDefaultPort && url.UserInfo.Length == 0;

    private static bool IsGameBlob(string value) =>
        value.StartsWith("blob:https://" + GameHost + "/", StringComparison.Ordinal);

    private void ChooseSaveFile(CoreWebView2DownloadStartingEventArgs args)
    {
        args.Handled = true;
        try
        {
            using var dialog = new SaveFileDialog
            {
                Filter = "Siberian Kino (*.nsk-save.json)|*.nsk-save.json|JSON (*.json)|*.json",
                FileName = Path.GetFileName(args.ResultFilePath),
                DefaultExt = "nsk-save.json",
                OverwritePrompt = true
            };
            if (dialog.ShowDialog(this) != DialogResult.OK)
            {
                args.Cancel = true;
                return;
            }

            string target = dialog.FileName;
            string temporary = Path.Combine(Path.GetDirectoryName(target)!, $".siberian-kino-{Guid.NewGuid():N}.tmp.json");
            var download = args.DownloadOperation;
            download.StateChanged += (_, _) =>
            {
                if (download.State == CoreWebView2DownloadState.InProgress || IsDisposed) return;
                BeginInvoke(() => FinishSave(download.State, temporary, target));
            };
            args.ResultFilePath = temporary;
        }
        catch (Exception exception)
        {
            args.Cancel = true;
            MessageBox.Show(this, exception.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void FinishSave(CoreWebView2DownloadState state, string temporary, string target)
    {
        try
        {
            if (state == CoreWebView2DownloadState.Completed)
            {
                using (var file = new FileStream(temporary, FileMode.Open, FileAccess.Write, FileShare.None))
                {
                    file.Flush(flushToDisk: true);
                }
                File.Move(temporary, target, overwrite: true);
            }
            else
            {
                File.Delete(temporary);
                MessageBox.Show(this, "Не удалось записать сохранение. / Could not write the save file.",
                    Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
        catch (Exception exception)
        {
            MessageBox.Show(this, $"{exception.Message}\n{temporary}", Text, MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static async Task PrepareRuntimeOnWindows10(string runtime)
    {
        if (OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000)) return;

        // Fixed Version renderer needs read and execute access for AppContainer on Windows 10.
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "icacls.exe"))
        {
            UseShellExecute = false,
            CreateNoWindow = true
        };
        foreach (string argument in new[] { runtime, "/grant", "*S-1-15-2-1:(OI)(CI)(RX)", "*S-1-15-2-2:(OI)(CI)(RX)" })
        {
            start.ArgumentList.Add(argument);
        }
        using Process process = Process.Start(start) ?? throw new InvalidOperationException("Не удалось запустить icacls.");
        await process.WaitForExitAsync();
        if (process.ExitCode != 0)
        {
            throw new IOException("Нет доступа к среде WebView2. Распакуйте игру в личную папку на локальном диске.");
        }
    }

    private void ShowStartupError(string message)
    {
        MessageBox.Show(this, message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }
}
