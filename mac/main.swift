import Cocoa
import WebKit
import CoreImage
import Security

private let scheduled = CommandLine.arguments.contains("--daily")
private let dailyNotice = Notification.Name("local.zhiyu.assistant.daily.11")
private let disabledKey = DailySchedule.disabledKey

private func manageSecret(_ operation:String, account:String, password:String?, reply:@escaping (Any?,String?)->Void) {
    guard !account.isEmpty, account.count <= 650 else {reply(nil,"无效账户");return}
    var query:[String:Any]=[
        kSecClass as String:kSecClassGenericPassword,
        kSecAttrAccount as String:account,
        kSecAttrService as String:"local.zhiyu.assistant.model"
    ]
    if operation=="readKey" {
        query[kSecReturnData as String]=true
        query[kSecMatchLimit as String]=kSecMatchLimitOne
        var value:CFTypeRef?
        let status=SecItemCopyMatching(query as CFDictionary,&value)
        if status==errSecItemNotFound {reply("",nil);return}
        if status==errSecSuccess,let data=value as? Data {reply(String(decoding:data,as:UTF8.self),nil)}
        else {reply(nil,"无法读取钥匙串中的模型密钥。")}
        return
    }
    if operation=="deleteKey" {
        let status=SecItemDelete(query as CFDictionary)
        if status==errSecSuccess||status==errSecItemNotFound {reply(true,nil)} else {reply(nil,"无法删除密钥。")}
        return
    }
    guard let credential=password, !credential.isEmpty else {reply(nil,"缺少密钥");return}
    let changes=[kSecValueData as String:Data(credential.utf8)]
    var status=SecItemUpdate(query as CFDictionary,changes as CFDictionary)
    if status==errSecItemNotFound {
        query[kSecValueData as String]=Data(credential.utf8)
        query[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        status=SecItemAdd(query as CFDictionary,nil)
    }
    if status==errSecSuccess{reply(true,nil)}else{reply(nil,"无法保存密钥。")}
}


final class DragArea: NSView {
    override func mouseDown(with event: NSEvent) {
        guard let w = window else { return }
        if event.clickCount == 2 { w.zoom(nil) } else { w.performDrag(with: event) }
    }
}

final class Assistant: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    var window: NSWindow!
    var view: WKWebView!
    private var companion: Companion?
    private let voice = AssistantVoice()
    private let studio = StudioExport()
    private let helper = Process()
    private let life = Pipe()
    private var catalog = [String:URL]()
    private var sharePrefix = "http://127.0.0.1:17628/"
    private var serviceAddress: URL?
    private func menus() {
        let bar = NSMenu()
        func menu(_ title:String) -> NSMenu {
            let item = NSMenuItem()
            item.submenu = NSMenu(title:title)
            bar.addItem(item)
            return item.submenu!
        }
        let application = menu("个人助理")
        application.addItem(withTitle:"关于个人助理", action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent:"")
        application.addItem(.separator())
        application.addItem(withTitle:"偏好设置…", action:#selector(settings), keyEquivalent:",").target = self
        application.addItem(withTitle:"隐藏个人助理", action:#selector(NSApplication.hide(_:)), keyEquivalent:"h")
        application.addItem(withTitle:"退出个人助理", action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        let edit = menu("编辑")
        for (name, action, key) in [("撤销","undo:","z"), ("重做","redo:","Z"), ("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:name,action:NSSelectorFromString(action),keyEquivalent:key)
        }
        let win = menu("窗口")
        win.addItem(withTitle:"最小化",action:#selector(NSWindow.miniaturize(_:)),keyEquivalent:"m")
        win.addItem(withTitle:"缩放",action:#selector(NSWindow.zoom(_:)),keyEquivalent:"")
        win.addItem(withTitle:"关闭",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        win.addItem(.separator())
        win.addItem(withTitle:"回到主窗口",action:#selector(raiseMain),keyEquivalent:"1").target=self
        win.addItem(withTitle:"显示或隐藏小橘",action:#selector(toggleCat),keyEquivalent:"2").target=self
        win.addItem(withTitle:"伙伴与语音设置…",action:#selector(voicePanel),keyEquivalent:"3").target=self
        win.addItem(withTitle:"和小橘说话",action:#selector(talk),keyEquivalent:"4").target=self
        NSApp.windowsMenu = win
        NSApp.mainMenu = bar
    }
    @objc func raiseMain() {
        companion?.dismiss()
        window?.deminiaturize(nil)
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }
    @objc func settings() { raiseMain();view?.evaluateJavaScript("openSettings()") }
    @objc func voicePanel() { raiseMain();view?.evaluateJavaScript("voiceSettings()") }
    @objc func talk() {
        if companion?.enabled == true { companion?.toggle() }
        else { raiseMain();view?.evaluateJavaScript("openBuddy()") }
    }
    @objc func toggleCat() { sendAction("togglePet","") }
    func sendAction(_ action:String, _ text:String, reply:Companion.Reply? = nil) {
        guard let view else {reply?(nil,"主窗口还在启动，请稍后重试。");return}
        // Acknowledge receipt, including a busy/rejected result. Only the
        // original main frame can decide when it is safe to clear a draft.
        view.callAsyncJavaScript("""
            if (typeof window.buddyAction !== 'function') throw new Error('not ready');
            const accepted = await window.buddyAction(action,text);
            return action === 'send' || action === 'ask' ? accepted === true : accepted !== false;
            """,arguments:["action":action,"text":text],in:nil,in:.page) { result in
            switch result {
            case .success(let accepted): reply?(accepted as? Bool ?? false,nil)
            case .failure: reply?(nil,"未收到小橘的确认，请在主窗口检查后重试。")
            }
        }
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {
        raiseMain()
        return true
    }
    func windowShouldClose(_ sender:NSWindow)->Bool {
        if companion?.enabled == true {
            sender.orderOut(nil)
            sendAction("mainHidden","")
        } else { NSApp.terminate(nil) }
        return false
    }

    @objc private func dailyTrigger(_ notification: Notification) {
        guard !UserDefaults.standard.bool(forKey:disabledKey) else {return}
        view?.evaluateJavaScript("window.autoBrief=true; if(typeof checkDaily==='function'){void checkDaily()}")
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        if scheduled && UserDefaults.standard.bool(forKey:disabledKey){NSApp.terminate(nil);return}

        if let id = Bundle.main.bundleIdentifier,
           let running = NSRunningApplication.runningApplications(withBundleIdentifier:id).first(where: {
               $0.processIdentifier != ProcessInfo.processInfo.processIdentifier && $0.isFinishedLaunching
           }) {
            if scheduled {
                DistributedNotificationCenter.default().postNotificationName(dailyNotice,object:nil,userInfo:nil,deliverImmediately:true)
            } else {
                running.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
            }
            NSApp.terminate(nil)
            return
        }
        menus()
        DistributedNotificationCenter.default().addObserver(self,selector:#selector(dailyTrigger(_:)),name:dailyNotice,object:nil)
        guard let service = Bundle.main.url(forAuxiliaryExecutable:"ZhiyuService") else { fail("缺少本地资讯服务。");return }
        let output = Pipe()
        helper.executableURL = service
        helper.arguments = ["-native"]
        helper.standardInput = life
        helper.standardOutput = output
        do {try helper.run()} catch {fail(error.localizedDescription);return}
        let line = String(decoding:output.fileHandleForReading.availableData,as:UTF8.self).trimmingCharacters(in:.whitespacesAndNewlines)
        guard line.hasPrefix(sharePrefix+"#"), let address = URL(string:line) else {
            fail("本机端口 17628 被占用。请关闭其他个人助理窗口或该端口上的程序，然后重新打开。");return
        }
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1366,height:900)
        let size = NSRect(x:0,y:0,width:min(frame.width-40,1340),height:min(frame.height-36,920))
        window = NSWindow(contentRect:size,styleMask:[.titled,.closable,.miniaturizable,.resizable,.fullSizeContentView],backing:.buffered,defer:false)
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.title = "个人助理"
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.minSize = NSSize(width:850,height:570)
        window.backgroundColor = .white
        window.center()
        window.setFrameAutosaveName("ZhiyuWindow")
        let config = WKWebViewConfiguration()
        // Optional, user-owned migration data is never embedded in the app.
        let profile = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/个人助理/interests.json")
        if let bytes = try? Data(contentsOf:profile), bytes.count < 16384,
           let values = try? JSONSerialization.jsonObject(with:bytes) as? [String:Any] {
            let known = values.filter { ["research","jobTerms","follows"].contains($0.key) }
            if let data = try? JSONSerialization.data(withJSONObject:known) {
                let preload = "window.deviceInterests=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('\(data.base64EncodedString())'),c=>c.charCodeAt(0))))"
                config.userContentController.addUserScript(WKUserScript(source:preload,injectionTime:.atDocumentStart,forMainFrameOnly:true))
            }
        }
        let reminder = DailySchedule.saved()
        let reminderScript = "window.macReminder={enabled:\(reminder.enabled),time:'\(reminder.time)'}"
        config.userContentController.addUserScript(WKUserScript(source:reminderScript,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        // The desktop companion still sends commands to the hidden main view.
        if #available(macOS 14.0, *) {config.preferences.inactiveSchedulingPolicy = .throttle}
        if scheduled {
            config.userContentController.addUserScript(WKUserScript(source:"window.autoBrief=true",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"desktop")
        let content = window.contentView!
        view = WKWebView(frame:content.bounds,configuration:config)
        view.navigationDelegate = self
        view.autoresizingMask = [.width,.height]
        content.addSubview(view)
        let drag = DragArea(frame:NSRect(x:86,y:content.bounds.height-20,width:content.bounds.width-86,height:20))
        drag.autoresizingMask = [.width,.minYMargin]
        content.addSubview(drag)
        voice.onEvent = { [weak self] event in
            self?.view.callAsyncJavaScript("window.receiveVoice?.(event)",arguments:["event":event],in:nil,in:.page,completionHandler:nil)
        }
        companion = Companion(sharePrefix)
        companion?.action = { [weak self] action,text,reply in
            guard let self else {reply?(nil,"个人助理已退出。");return}
            self.sendAction(action,text,reply:reply)
        }
        serviceAddress = address
        view.load(URLRequest(url:address))
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }
    func fail(_ msg:String) {
        let alert = NSAlert()
        alert.messageText = "未能打开个人助理"
        alert.informativeText = msg
        alert.runModal()
        NSApp.terminate(nil)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { companion?.enabled != true }
    func applicationWillTerminate(_ notification:Notification) {
        studio.shutdown()
        companion?.shutdown()
        voice.shutdown()
        life.fileHandleForWriting.closeFile()
        if helper.isRunning {helper.terminate()}
    }
    private func png(_ icon:NSImage, size:Int) -> String {
        guard let bits = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:size,pixelsHigh:size,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0) else { return "" }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bits)
        NSGraphicsContext.current?.imageInterpolation = .high
        icon.draw(in:NSRect(x:0,y:0,width:size,height:size))
        NSGraphicsContext.restoreGraphicsState()
        return "data:image/png;base64,"+(bits.representation(using:.png,properties:[:])?.base64EncodedString() ?? "")
    }
    private func apps() -> [[String:String]] {
        let fm = FileManager.default
        let names = ["WeChat":"微信","Lark":"飞书","Google Chrome":"Chrome","Visual Studio Code":"VS Code","NeteaseMusic":"网易云音乐","QQMusic":"QQ音乐","TencentMeeting":"腾讯会议","Notes":"备忘录","Mail":"邮件","Calendar":"日历","Reminders":"提醒事项","Calculator":"计算器","Messages":"信息","Music":"音乐","Maps":"地图","Photos":"照片","Safari":"Safari 浏览器","System Settings":"系统设置","Shortcuts":"快捷指令"]
        var list = [[String:String]]()
        catalog.removeAll()
        let directories = ["/Applications","/System/Applications",NSHomeDirectory()+"/Applications","/System/Applications/Utilities"]
        for path in directories {
            let urls = (try? fm.contentsOfDirectory(at:URL(fileURLWithPath:path),includingPropertiesForKeys:nil,options:.skipsHiddenFiles)) ?? []
            for url in urls where url.pathExtension == "app" {
                guard let bundle = Bundle(url:url), let key = bundle.bundleIdentifier,
                    catalog[key] == nil, key != Bundle.main.bundleIdentifier,
                    bundle.object(forInfoDictionaryKey:"LSUIElement") as? Bool != true,
                    bundle.executableURL != nil else {continue}
                let base = url.deletingPathExtension().lastPathComponent
                if base.hasSuffix("URL Handler") || base == "个人助理" {continue}
                let title = names[base] ?? (bundle.object(forInfoDictionaryKey:"CFBundleDisplayName") as? String ?? base)
                catalog[key] = url
                let icon = NSWorkspace.shared.icon(forFile:url.path)
                list.append(["ID":key,"Name":title,"Base":base,"Icon":png(icon,size:96)])
            }
        }
        return list
    }
    private func qr(_ url:String) -> String? {
        guard let f = CIFilter(name:"CIQRCodeGenerator") else { return nil }
        f.setValue(Data(url.utf8),forKey:"inputMessage")
        guard let result = f.outputImage?.transformed(by:CGAffineTransform(scaleX:8,y:8)),
              let cg = CIContext().createCGImage(result,from:result.extent) else {return nil}
        return "data:image/png;base64,"+(NSBitmapImageRep(cgImage:cg).representation(using:.png,properties:[:])?.base64EncodedString() ?? "")
    }
    func userContentController(_ controller:WKUserContentController, didReceive message:WKScriptMessage,replyHandler reply:@escaping (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.absoluteString.hasPrefix(sharePrefix)==true,
              let body = message.body as? [String:String], let op = body["op"] else {reply(nil,"无法访问");return}
        let id = body["id"] ?? ""
        switch op {
        case "paperImport":
            guard message.webView === view, message.frameInfo.request.url?.path == "/" else {
                reply(nil,"请从主窗口选择文件。");return
            }
            PaperImport.open(window:window,reply:reply)
        case "studioNarrate","studioSave","studioMovieBegin","studioMovieFrame","studioMovieFinish","studioMovieCancel":
            guard message.webView === view, message.frameInfo.request.url?.path == "/" else {
                reply(nil,"请从主窗口导出。");return
            }
            studio.handle(body,window:window,reply:reply)
        case "title": window.title=String(id.prefix(12));reply(true,nil)
        case "notice":
            guard let enabled = body["enabled"], enabled=="1" || enabled=="0",
                  let reminder = DailySchedule(id, enabled:enabled=="1") else {
                reply(nil,"请使用 00:00 至 23:59 之间的提醒时间。");return
            }
            DailySchedule.queue.async {
                do {
                    try reminder.install()
                    DispatchQueue.main.async { reply(true,nil) }
                } catch {
                    DispatchQueue.main.async { reply(nil,error.localizedDescription) }
                }
            }
        case "raise":
            raiseMain()
            reply(true,nil)
        case "pet":
            companion?.set(id)
            if companion?.enabled==false && window.isVisible==false {raiseMain()}
            reply(companion?.settings,nil)
        case "buddySync":
            companion?.sync(id)
            reply(true,nil)
        case "inputStatus","qwenStatus","qwenUnload","voices","speak","pauseSpeech","resumeSpeech","stopSpeech","listen","stopListen","cancelListen":
            voice.handle(body,reply:reply)
        case "writeKey","readKey","deleteKey": manageSecret(op,account:id,password:body["secret"],reply:reply)
        case "list": reply(["apps":apps(),"name":NSUserName()] as [String:Any],nil)
        case "launch":
            guard let url = catalog[id] else {reply(nil,"未找到应用");return}
            NSWorkspace.shared.openApplication(at:url,configuration:NSWorkspace.OpenConfiguration()){_,error in
                if let err=error {reply(nil,err.localizedDescription)} else {reply(true,nil)}
            }
        case "qr": reply(qr(id),nil)
        case "link":
            if let url = URL(string:id),url.scheme=="https",url.host != nil {reply(NSWorkspace.shared.open(url),nil)}
            else {reply(nil,"仅支持 HTTPS 网站")}
        default: reply(nil,"未知操作")
        }
    }
    func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        guard webView === view, let target = navigationAction.targetFrame,
              let url = navigationAction.request.url else {decisionHandler(.cancel);return}
        if target.isMainFrame {
            decisionHandler(url.absoluteString.hasPrefix(sharePrefix) && url.path == "/" ? .allow : .cancel)
        } else {
            let studioFrame = url.absoluteString == sharePrefix+"studio-frame.html"
            decisionHandler(studioFrame ? .allow : .cancel)
        }
    }
    func webView(_ webView:WKWebView,didStartProvisionalNavigation navigation:WKNavigation!) {
        studio.shutdown()
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        companion?.mainViewReady()
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView) {
        studio.shutdown()
        voice.shutdown()
        // The front end removes the session fragment after boot. A fresh
        // WebKit process cannot rely on the old process's sessionStorage.
        if let serviceAddress { webView.load(URLRequest(url:serviceAddress)) }
        else { webView.reload() }
    }
}
if CommandLine.arguments.contains("--register-daily") {
    let reminder = DailySchedule.saved()
    do {
        try reminder.install(force:true)
        print(reminder.enabled ? "每日简报已设为 \(reminder.time)" : "日报提醒已关闭，保留时间 \(reminder.time)")
        exit(0)
    } catch {
        FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
        exit(1)
    }
}
if CommandLine.arguments.contains("--voice-status") {print(AssistantVoice.inputStatus());exit(0)}
if scheduled && UserDefaults.standard.bool(forKey:disabledKey) { exit(0) }
let application = NSApplication.shared
let delegate = Assistant()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()
