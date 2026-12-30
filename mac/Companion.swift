import Cocoa
import WebKit

// The desktop panel has no access to the main window's credentials or native bridge.
private final class ChatPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}
private final class CatHandle: NSView {
    weak var companion: Companion?
    private var anchor = NSPoint.zero
    private var origin = NSPoint.zero
    private var moved = false
    override func accessibilityPerformPress() -> Bool { companion?.toggle();return true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func resetCursorRects() { addCursorRect(bounds,cursor:.openHand) }
    override func mouseDown(with event: NSEvent) {
        anchor = NSEvent.mouseLocation
        origin = window?.frame.origin ?? .zero
        moved = false
    }
    override func mouseDragged(with event: NSEvent) {
        let p = NSEvent.mouseLocation
        let dx = p.x - anchor.x, dy = p.y - anchor.y
        if moved || hypot(dx,dy)>3 {
            moved = true
            companion?.move(to:NSPoint(x:origin.x+dx,y:origin.y+dy))
        }
    }
    override func mouseUp(with event: NSEvent) {
        if moved { companion?.remember() }
        else { companion?.toggle() }
    }
    override func rightMouseDown(with event:NSEvent) {
        companion?.options(event,in:self)
    }
}

final class Companion: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply, NSWindowDelegate {
    private let cat = NSPanel(contentRect:.zero,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    private let chat = ChatPanel(contentRect:NSRect(x:0,y:0,width:353,height:396),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    private let figure = WKWebView()
    private let panel = WKWebView()
    private let defaults = UserDefaults.standard
    private let base: String
    private var latest = ""
    private var mood = ""
    typealias Reply = (Any?,String?) -> Void
    var action: ((String,String,Reply?) -> Void)?
    private func dispatch(_ command:String, _ text:String = "", reply:Reply? = nil) {
        guard let action else { reply?(nil,"小橘还在启动，请稍后重试。");return }
        action(command,text,reply)
    }
    var enabled:Bool { !defaults.bool(forKey:"hideCompanion") }
    var size:Int {
        let value = defaults.integer(forKey:"companionSize")
        return [82,112,148].contains(value) ? value : 112
    }
    var settings:[String:Any] { ["enabled":enabled,"size":size] }
    init(_ prefix:String) {
        base = prefix
        super.init()
        for (window,web,name) in [(cat,figure,"cat.html"),(chat,panel,"buddy.html")] {
            window.isReleasedWhenClosed = false
            window.isOpaque = false
            window.backgroundColor = .clear
            window.hidesOnDeactivate = false
            window.hasShadow = window === chat
            window.level = .floating
            window.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary,.ignoresCycle]
            window.isExcludedFromWindowsMenu = true
            web.setValue(false,forKey:"drawsBackground")
            web.underPageBackgroundColor = .clear
            web.navigationDelegate = self
            if window === chat {
                window.contentView = web
            } else if let content = window.contentView {
                web.frame = content.bounds
                web.autoresizingMask = [.width,.height]
                content.addSubview(web)
            }
            if web === panel {
                web.configuration.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"companion")
                web.wantsLayer = true
                web.layer?.cornerRadius = 23
                web.layer?.masksToBounds = true
                chat.delegate = self
                chat.initialFirstResponder = panel
            }
            web.load(URLRequest(url:URL(string:base+name)!))
        }
        cat.setContentSize(NSSize(width:size,height:size))
        let handle = CatHandle(frame:cat.contentView!.bounds)
        handle.autoresizingMask = [.width,.height]
        handle.companion = self
        handle.toolTip = "小橘 · 点击对话，拖动换位置，右键设置"
        cat.title = "小橘桌面伙伴"
        chat.title = "和小橘说话"
        handle.setAccessibilityElement(true)
        handle.setAccessibilityRole(.button)
        handle.setAccessibilityLabel("小橘桌面伙伴")
        cat.contentView?.addSubview(handle)
        let rect = NSScreen.main?.visibleFrame ?? .zero
        let origin = defaults.string(forKey:"companionPoint").map(NSPointFromString) ??
            NSPoint(x:rect.maxX-CGFloat(size)-22,y:rect.minY+22)
        move(to:origin)
        if enabled { cat.orderFrontRegardless() }
        NotificationCenter.default.addObserver(self,selector:#selector(reflow),name:NSApplication.didChangeScreenParametersNotification,object:nil)
    }
    @objc func reflow() { move(to:cat.frame.origin) }
    func remember() { defaults.set(NSStringFromPoint(cat.frame.origin),forKey:"companionPoint") }
    func move(to p:NSPoint) {
        let center = NSPoint(x:p.x+cat.frame.width/2,y:p.y+cat.frame.height/2)
        guard let screen = NSScreen.screens.first(where:{$0.frame.contains(center)}) ?? cat.screen ?? NSScreen.main else {return}
        let r=screen.visibleFrame.insetBy(dx:4,dy:4)
        let pos=NSPoint(x:max(r.minX,min(p.x,r.maxX-cat.frame.width)),y:max(r.minY,min(p.y,r.maxY-cat.frame.height)))
        cat.setFrameOrigin(pos)
        let x = cat.frame.midX > r.midX ? pos.x-chat.frame.width-6 : cat.frame.maxX+6
        let y = pos.y > r.midY ? cat.frame.maxY-chat.frame.height : pos.y
        chat.setFrameOrigin(NSPoint(x:max(r.minX,min(x,r.maxX-chat.frame.width)),y:max(r.minY,min(y,r.maxY-chat.frame.height))))
    }
    func set(_ value:String) {
        switch value {
        case "on","off":
            defaults.set(value=="off",forKey:"hideCompanion")
            if enabled { reflow();cat.orderFrontRegardless() }
            else { dismiss();cat.orderOut(nil) }
        case "dismiss": dismiss()
        case "toggle": toggle()
        case "reset":
            if let rect=NSScreen.main?.visibleFrame {
                move(to:NSPoint(x:rect.maxX-CGFloat(size)-22,y:rect.minY+22))
                remember()
            }
        default:
            if let n=Int(value), [82,112,148].contains(n) {
                defaults.set(n,forKey:"companionSize")
                cat.setContentSize(NSSize(width:n,height:n))
                reflow()
                remember()
            }
        }
    }
    func dismiss() {
        guard chat.isVisible else {return}
        chat.orderOut(nil)
        dispatch("dismissed")
    }
    // The menu shortcut focuses the web view, but not its HTML text field.
    private func focusDraft() {
        guard chat.isKeyWindow else {return}
        panel.evaluateJavaScript("document.querySelector('#buddy input')?.focus({preventScroll:true})")
    }
    func mainViewReady() {
        guard chat.isVisible else {return}
        dispatch("welcome")
    }
    func toggle() {
        guard enabled else {return}
        if chat.isVisible { dismiss();return }
        reflow()
        chat.makeKeyAndOrderFront(nil)
        chat.makeFirstResponder(panel)
        focusDraft()
        dispatch("welcome")
    }
    func windowDidResignKey(_ notification:Notification) {
        // Keep the panel visible across the system's first microphone permission prompt.
        DispatchQueue.main.async { [weak self] in
            guard let self, self.chat.isVisible, !self.chat.isKeyWindow else { return }
            self.dispatch("blur")
        }
    }
    func options(_ event:NSEvent, in view:NSView) {
        let menu=NSMenu()
        for (title,command) in [("和小橘说话","toggle"),("打开个人助理","main"),("朗读今日简报","read"),("伙伴与语音设置…","settings"),("隐藏桌面伙伴","hide")] {
            let item=menu.addItem(withTitle:title,action:#selector(picked(_:)),keyEquivalent:"")
            item.representedObject=command
            item.target=self
        }
        NSMenu.popUpContextMenu(menu,with:event,for:view)
    }
    @objc private func picked(_ sender:NSMenuItem) {
        guard let command=sender.representedObject as? String else {return}
        if command=="toggle" {toggle()}
        else { if command=="read" && !chat.isVisible {toggle()};dispatch(command) }
    }
    func sync(_ json:String) {
        latest=json
        refreshChat()
        if let state=try? JSONSerialization.jsonObject(with:Data(json.utf8)) as? [String:Any],
           let next=state["mood"] as? String, next != mood {
            mood=next
            refreshCat()
        }
    }
    private func refreshChat() {
        if !latest.isEmpty && chat.isVisible {
            panel.callAsyncJavaScript("window.renderBuddy?.(JSON.parse(data))",arguments:["data":latest],in:nil,in:.page,completionHandler:nil)
        }
    }
    private func refreshCat() {
        figure.callAsyncJavaScript("document.querySelector('img').src = 'kitten.svg#' + mood",arguments:["mood":mood],in:nil,in:.page,completionHandler:nil)
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        if webView === panel { refreshChat();focusDraft() } else { refreshCat() }
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        let expected=base+(webView === panel ? "buddy.html":"cat.html")
        decisionHandler(action.request.url?.absoluteString==expected ? .allow:.cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){webView.reload()}
    func userContentController(_ c:WKUserContentController,didReceive message:WKScriptMessage,replyHandler reply:@escaping Reply) {
        guard message.webView === panel, message.frameInfo.isMainFrame,
              message.frameInfo.request.url?.absoluteString==base+"buddy.html",
              let b=message.body as? [String:String],let op=b["action"] else {
            reply(nil,"无法识别小橘的消息，请重新打开对话。");return
        }
        if op=="close" {dismiss();reply(true,nil);return}
        let text=b["text"] ?? ""
        guard text.count <= 360 else {reply(nil,"请缩短消息后再发送。");return}
        dispatch(op,text,reply:reply)
    }
    func shutdown() {
        panel.configuration.userContentController.removeScriptMessageHandler(forName:"companion",contentWorld:.page)
        NotificationCenter.default.removeObserver(self)
    }
}
