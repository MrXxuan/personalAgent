// Run via scripts/check.sh on macOS. Uses a fresh non-persistent web view,
// the same server and sandbox as the app, and no personal data or API calls.
import Cocoa
import WebKit
import AVFoundation

@main
final class StudioWebKitTest: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    private let service = Process(), input = Pipe(), output = Pipe()
    private var view: WKWebView!
    private var prefix = ""

    static func main() {
        let app = NSApplication.shared, test = StudioWebKitTest()
        app.setActivationPolicy(.prohibited)
        app.delegate = test
        withExtendedLifetime(test) { app.run() }
    }

    private func finish(_ status: Int32) {
        input.fileHandleForWriting.closeFile()
        exit(status)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        do {
            service.executableURL = URL(fileURLWithPath: ".work/studio-browser.test")
            service.arguments = ["-test.run=^TestStudioBrowserServer$"]
            service.environment = ["STUDIO_BROWSER_TEST":"1"]
            service.standardInput = input
            service.standardOutput = output
            try service.run()
            let line = String(decoding:output.fileHandleForReading.availableData, as:UTF8.self)
            prefix = line.trimmingCharacters(in:.whitespacesAndNewlines) + "/"
            guard let address = URL(string:prefix), address.host == "127.0.0.1", address.port != nil else {
                print("Could not start isolated test service")
                finish(1)
                return
            }
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            view = WKWebView(frame:NSRect(x:0,y:0,width:1100,height:780),configuration:config)
            view.navigationDelegate = self
            view.load(URLRequest(url:address))
            DispatchQueue.main.asyncAfter(deadline:.now()+40) {
                print("WebKit preview timed out")
                self.finish(1)
            }
        } catch {
            print(error)
            finish(1)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let target = action.targetFrame?.isMainFrame == true ? prefix : prefix+"studio-frame.html"
        decisionHandler(action.request.url?.absoluteString == target ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        view.callAsyncJavaScript("""
        const c=document.createElement('canvas');c.width=960;c.height=540;
        const frames=[];
        for(const kind of ['game','video']){
            const p=studioPlayer(c,studioExamples[kind],8,'studio-frame.html');
            try{
                for(let n=0;n<(kind==='video'?24:2);n++){
                    await p.step(n/24,n?1/24:0);
                    const image=c.toDataURL('image/jpeg',.94).split(',')[1];
                    if(image.length<12000)throw Error('Missing canvas content');
                    if(kind==='video')frames.push(image);
                }
            }finally{p.dispose()}
        }
        return frames
        """, arguments:[:], in:nil, in:.page) { result in
            Task { @MainActor in
                do {
                    guard let frames = try result.get() as? [String], frames.count == 24,
                          frames.first != frames.last else {
                        print("WebKit did not render the animation")
                        self.finish(1)
                        return
                    }
                    try await self.verifyMovie(frames)
                    print("PASS WebKit isolated game, animation and one second of MP4")
                    self.finish(0)
                } catch {
                    print((error as NSError).userInfo)
                    self.finish(1)
                }
            }
        }
    }

    private func verifyMovie(_ frames:[String]) async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString+".mp4")
        defer { try? FileManager.default.removeItem(at:file) }
        let movie = try StudioMovie(url:file, seconds:1)
        do {
            for (index,frame) in frames.enumerated() {
                try movie.append(index:String(index), jpeg:frame)
            }
            let done = DispatchSemaphore(value:0)
            try movie.finish { done.signal() }
            precondition(done.wait(timeout:.now()+15) == .success)
            try movie.publish()
            let asset = AVURLAsset(url:file)
            let duration = try await asset.load(.duration)
            let track = try await asset.loadTracks(withMediaType:.video).first
            let rate = try await track?.load(.nominalFrameRate)
            let size = try await track?.load(.naturalSize)
            precondition(abs(duration.seconds-1)<0.005 && rate == 24 && size == CGSize(width:960,height:540))
        } catch {
            movie.cancel()
            throw error
        }
    }
}
