import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    var server: Process?
    var stopping = false
    var ready = false
    let errors = Pipe()
    let output = Pipe()
    let url = URL(string: "http://127.0.0.1:5173/")!

    func showError(_ message: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "ALE PCB Studio"
        alert.informativeText = message
        alert.runModal()
        stopping = true
        NSApp.terminate(nil)
    }

    func openChrome() {
        guard let chrome = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") else {
            showError("Google Chrome doit être installé pour ouvrir ALE PCB Studio.")
            return
        }
        NSWorkspace.shared.open([url], withApplicationAt: chrome, configuration: NSWorkspace.OpenConfiguration()) { _, error in
            if let error = error {
                DispatchQueue.main.async { self.showError(error.localizedDescription) }
            }
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let item = NSMenuItem()
        let submenu = NSMenu()
        submenu.addItem(withTitle: "Ouvrir dans Chrome", action: #selector(reopen), keyEquivalent: "o").target = self
        submenu.addItem(.separator())
        submenu.addItem(withTitle: "Quitter ALE PCB Studio", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.submenu = submenu
        menu.addItem(item)
        NSApp.mainMenu = menu

        guard let resources = Bundle.main.resourceURL else { return }
        let process = Process()
        process.executableURL = resources.appendingPathComponent("node")
        process.arguments = [resources.appendingPathComponent("server.mjs").path]
        process.standardOutput = output
        process.standardError = errors
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "NODE_OPTIONS")
        environment.removeValue(forKey: "NODE_PATH")
        process.environment = environment
        process.terminationHandler = { _ in
            let data = self.errors.fileHandleForReading.readDataToEndOfFile()
            DispatchQueue.main.async {
                if !self.stopping {
                    self.showError(String(data: data, encoding: .utf8) ?? "Le serveur local s’est arrêté.")
                }
            }
        }
        server = process
        do {
            try process.run()
            DispatchQueue.global().async {
                let data = self.output.fileHandleForReading.availableData
                if String(data: data, encoding: .utf8)?.contains("READY") == true {
                    DispatchQueue.main.async {
                        self.ready = true
                        self.openChrome()
                    }
                }
            }
        } catch { showError(error.localizedDescription) }
    }

    @objc func reopen() { if ready { openChrome() } }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        reopen()
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if ready && !stopping {
            let alert = NSAlert()
            alert.messageText = "Quitter ALE PCB Studio ?"
            alert.informativeText = "Enregistrez votre projet et terminez toute opération CNC avant de quitter. Le serveur local sera arrêté ; l’onglet Chrome restera ouvert."
            alert.addButton(withTitle: "Annuler")
            alert.addButton(withTitle: "Quitter")
            if alert.runModal() != .alertSecondButtonReturn { return .terminateCancel }
        }
        stopping = true
        if server?.isRunning == true {
            server?.terminate()
            server?.waitUntilExit()
        }
        return .terminateNow
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
