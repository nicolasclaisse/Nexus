import Cocoa
import WebKit

class QGWebView: WKWebView {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        guard event.modifierFlags.contains(.command) else { return super.performKeyEquivalent(with: event) }
        switch event.charactersIgnoringModifiers {
        case "c": return NSApp.sendAction(#selector(NSText.copy(_:)), to: nil, from: self)
        case "v": return NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: self)
        case "x": return NSApp.sendAction(#selector(NSText.cut(_:)), to: nil, from: self)
        case "a": return NSApp.sendAction(#selector(NSText.selectAll(_:)), to: nil, from: self)
        case "z": return NSApp.sendAction(Selector(("undo:")), to: nil, from: self)
        default: return super.performKeyEquivalent(with: event)
        }
    }
}

class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var webView: QGWebView!
    private var server: Process?
    private var serverLog: FileHandle?
    private var terminating = false
    private let baseURL: URL = {
        let port = Bundle.main.object(forInfoDictionaryKey: "QGServerPort") as? Int ?? 7777
        return URL(string: "http://localhost:\(port)")!
    }()
    private let logURL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/QG/server.log")

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Quitter QG", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        menu.addItem(appItem)
        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "Présentation")
        let reload = viewMenu.addItem(withTitle: "Recharger", action: #selector(reloadPage), keyEquivalent: "r")
        reload.target = self
        viewItem.submenu = viewMenu
        menu.addItem(viewItem)
        NSApp.mainMenu = menu

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 950),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "QG"
        window.center()
        window.setFrameAutosaveName("QG")
        webView = QGWebView(frame: window.contentView!.bounds, configuration: WKWebViewConfiguration())
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        window.contentView = webView
        webView.loadHTMLString("<html lang='fr'><meta charset='utf-8'><body style='background:#111827;color:#e5e7eb;font:18px system-ui;padding:40px'>Démarrage du QG…</body></html>", baseURL: nil)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        connect()
    }

    @objc private func reloadPage() { webView.reload() }

    private func connect(attempt: Int = 0) {
        var request = URLRequest(url: baseURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 1)
        request.httpMethod = "GET"
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            DispatchQueue.main.async {
                guard let self = self, !self.terminating else { return }
                if (response as? HTTPURLResponse)?.statusCode == 200,
                   let data = data, String(data: data, encoding: .utf8)?.contains("<title>QG</title>") == true {
                    self.webView.load(URLRequest(url: self.baseURL))
                    return
                }
                if attempt == 0 {
                    do { try self.startServer() }
                    catch { self.showError(error.localizedDescription); return }
                }
                if let server = self.server, !server.isRunning {
                    self.showError("Le serveur QG s’est arrêté. Consultez \(self.logURL.path).")
                    return
                }
                guard attempt < 60 else {
                    self.showError("Le QG ne répond pas sur \(self.baseURL.absoluteString). Consultez \(self.logURL.path).")
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.connect(attempt: attempt + 1) }
            }
        }.resume()
    }

    private func startServer() throws {
        guard let project = Bundle.main.object(forInfoDictionaryKey: "QGProjectDirectory") as? String,
              let node = Bundle.main.object(forInfoDictionaryKey: "QGNodeExecutable") as? String else {
            throw NSError(domain: "QG", code: 1, userInfo: [NSLocalizedDescriptionKey: "Configuration de l’app manquante. Relancez yarn install:app depuis le projet QG."])
        }
        try FileManager.default.createDirectory(at: logURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !FileManager.default.fileExists(atPath: logURL.path) {
            FileManager.default.createFile(atPath: logURL.path, contents: nil)
        }
        let log = try FileHandle(forWritingTo: logURL)
        try log.seekToEnd()
        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = ["server/serve.mjs"]
        process.currentDirectoryURL = URL(fileURLWithPath: project)
        var environment = ProcessInfo.processInfo.environment
        let paths = [URL(fileURLWithPath: node).deletingLastPathComponent().path, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        environment["PATH"] = paths.joined(separator: ":") + ":" + (environment["PATH"] ?? "")
        environment["QG_PORT"] = String(baseURL.port!)
        process.environment = environment
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = log
        process.standardError = log
        try process.run()
        serverLog = log
        server = process
    }

    private func showError(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "Impossible d’ouvrir le QG"
        alert.informativeText = message
        alert.alertStyle = .warning
        alert.addButton(withTitle: "Quitter")
        alert.beginSheetModal(for: window) { _ in NSApp.terminate(nil) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        terminating = true
        // A server already running in DevDash belongs to DevDash, not this app.
        if let server = server, server.isRunning { server.terminate() }
        try? serverLog?.close()
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload { decisionHandler(.download); return }
        if navigationAction.targetFrame?.isMainFrame == true, navigationAction.navigationType == .linkActivated,
           let url = navigationAction.request.url,
           url.host != baseURL.host || url.port != baseURL.port || url.scheme != baseURL.scheme {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { completionHandler(nil); return }
            do {
                if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
                completionHandler(url)
            } catch { completionHandler(nil) }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "QG"
        alert.informativeText = message
        alert.addButton(withTitle: "Confirmer")
        alert.addButton(withTitle: "Annuler")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "QG"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
