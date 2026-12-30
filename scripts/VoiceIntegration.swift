// Compile with -D SILENT_SPEECH_TEST and copy qwen_worker.py next to the test
// executable. Mixes at zero gain and never requests the microphone.
import Foundation

#if SILENT_SPEECH_TEST
@main
enum VoiceIntegration {
    private static let voice = AssistantVoice()
    private static var events:[String] = []
    private static let start = Date()
    private static func log(_ s:String) {
        print(String(format:"%.2fs ",Date().timeIntervalSince(start)) + s)
        fflush(stdout)
    }
    private static func call(_ op:String, _ text:String = "", _ speaker:String = "Vivian", rate:String = "1") -> [String:Any] {
        var status = [String:Any]()
        voice.handle(["op":op,"id":text,"voice":"qwen:"+speaker,"rate":rate]) { result, error in
            if let error {log(error);exit(1)}
            if let data = result as? [String:Any] {status = data}
        }
        return status
    }
    private static func loaded() -> Bool {
        let s=call("qwenStatus")
        guard s["available"] as? Bool == true, let value=s["loaded"] as? Bool else {
            log("Not installed or missing companion script");exit(1)
        }
        return value
    }
    private static func pump(_ duration:TimeInterval) {
        RunLoop.main.run(until:Date().addingTimeInterval(duration))
    }
    private static func expect(_ event:String, _ timeout:Double=70) {
        let end=Date().addingTimeInterval(timeout)
        while Date() < end && events.last != event {pump(0.04)}
        if events.last != event {log("Timeout for "+event);voice.shutdown();exit(1)}
    }
    static func main() {
        voice.onEvent={ e in
            let event=e["type"] ?? ""
            log(event+" "+(e["text"] ?? ""))
            if event=="error" {exit(1)}
            events.append(event)
        }
        guard !loaded() else {exit(2)}
        log("PASS status probe did not load the model")
        _=call("speak","你好，我是小橘。今天的重点已经准备好啦。")
        expect("preparing")
        expect("speaking")
        pump(0.5)
        _=call("pauseSpeech")
        expect("paused",1)
        pump(0.45)
        _=call("resumeSpeech")
        expect("speaking",1)
        expect("idle")
        guard loaded() else {exit(3)}
        log("PASS playback and pause/resume")
        _=call("speak","今天的简报准备好了，一起看看最新动态。","Serena",rate:"1.15")
        expect("speaking")
        expect("idle")
        guard loaded() else {exit(4)}
        log("PASS warm playback. Waiting for idle release")
        let idleStart = Date()
        while loaded() && Date().timeIntervalSince(idleStart)<75 {pump(0.25)}
        let idle=Date().timeIntervalSince(idleStart)
        guard !loaded(),idle>=59 else {log("Incorrect idle release");exit(5)}
        log("PASS automatic release after "+String(format:"%.2f",idle)+"s")
        _=call("speak","这是一次重新加载测试。")
        expect("speaking")
        _=call("stopSpeech")
        expect("idle",2)
        _=call("qwenUnload")
        guard !loaded() else {exit(6)}
        _=call("speak","停止准备测试。")
        _=call("stopSpeech")
        expect("idle",2)
        pump(1.0)
        guard !loaded() else {exit(7)}
        voice.shutdown()
        log("PASS reload, stop, unload, cancel preparation and shutdown")
    }
}
#endif
